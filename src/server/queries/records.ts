import "server-only";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { DateRange } from "@/lib/domain/dates";
import { db } from "@/server/db";
import {
  appointments,
  auditLogs,
  commissions,
  customerCards,
  customers,
  employees,
  expenseCategories,
  expenses,
  payments,
  products,
  saleItems,
  sales,
  salons,
  serviceCategories,
  services,
  stockMovements,
  users,
  type PaymentMethod,
  type SaleStatus,
} from "@/server/db/schema";

const n = (v: unknown) => Number(v ?? 0);
export const PAGE_SIZE = 25;

/* ─────────────────────────── Caisse (POS) ─────────────────────────── */

export async function getPosCatalog(salonId: string) {
  const [categories, serviceRows, staff] = await Promise.all([
    db
      .select({ id: serviceCategories.id, name: serviceCategories.name, color: serviceCategories.color })
      .from(serviceCategories)
      .where(and(eq(serviceCategories.salonId, salonId), eq(serviceCategories.isActive, true)))
      .orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.name)),
    db
      .select({
        id: services.id,
        name: services.name,
        price: services.price,
        durationMinutes: services.durationMinutes,
        categoryId: services.categoryId,
        grantsStamp: services.grantsStamp,
      })
      .from(services)
      .where(and(eq(services.salonId, salonId), eq(services.isActive, true), isNull(services.deletedAt)))
      .orderBy(asc(services.sortOrder), asc(services.name)),
    db
      .select({
        id: employees.id,
        firstName: employees.firstName,
        lastName: employees.lastName,
        color: employees.color,
      })
      .from(employees)
      .where(and(eq(employees.salonId, salonId), eq(employees.status, "ACTIVE"), isNull(employees.deletedAt)))
      .orderBy(asc(employees.firstName)),
  ]);
  const used = new Set(serviceRows.map((s) => s.categoryId));
  return { categories: categories.filter((c) => used.has(c.id)), services: serviceRows, employees: staff };
}

/**
 * Prestations vendues récemment (60 derniers jours), de la plus récente à la plus ancienne :
 * onglet « Récentes » de la caisse.
 */
export async function getRecentServiceIds(salonId: string, limit = 16): Promise<string[]> {
  const rows = await db
    .select({ id: saleItems.serviceId })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(
      and(
        eq(saleItems.salonId, salonId),
        eq(saleItems.itemType, "SERVICE"),
        sql`${saleItems.serviceId} is not null`,
        sql`${sales.status} <> 'CANCELLED'`,
        gte(sales.createdAt, sql`now() - interval '60 days'`),
      ),
    )
    .groupBy(saleItems.serviceId)
    .orderBy(desc(sql`max(${sales.createdAt})`))
    .limit(limit);
  return rows.map((r) => r.id!);
}

/* ─────────────────────────── Ventes ─────────────────────────── */

export type SaleFilters = {
  range?: DateRange;
  customerId?: string;
  employeeId?: string;
  serviceId?: string;
  method?: PaymentMethod;
  status?: SaleStatus;
  /** Lieu de la prestation : au salon ou à domicile. */
  place?: "salon" | "domicile";
  /** Ventes « payer plus tard » pas encore soldées (toutes dates). */
  unpaid?: boolean;
  q?: string;
  page?: number;
};

/** Ventes en attente de paiement : nombre et total restant dû. */
export async function getUnpaidSummary(salonId: string, customerId?: string) {
  const [row] = await db
    .select({ count: count(), due: sql`coalesce(sum(${sales.amountDue}), 0)`.mapWith(Number) })
    .from(sales)
    .where(
      and(
        eq(sales.salonId, salonId),
        ne(sales.status, "CANCELLED"),
        gt(sales.amountDue, 0),
        customerId ? eq(sales.customerId, customerId) : undefined,
      ),
    );
  return row;
}

/** Ce que chaque client doit encore au salon (ventes « payer plus tard » non soldées), du plus gros au plus petit. */
export async function listUnpaidByCustomer(salonId: string) {
  const name = sql<string>`coalesce(nullif(trim(concat_ws(' ', ${customers.firstName}, ${customers.lastName})), ''), ${sales.customerName}, 'Client sans nom')`;
  return db
    .select({
      customerId: sales.customerId,
      name,
      count: count(),
      due: sql`sum(${sales.amountDue})`.mapWith(Number),
      oldest: sql<Date>`min(${sales.createdAt})`.mapWith((v) => new Date(v)),
    })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .where(and(eq(sales.salonId, salonId), ne(sales.status, "CANCELLED"), gt(sales.amountDue, 0)))
    .groupBy(sales.customerId, name)
    .orderBy(desc(sql`sum(${sales.amountDue})`), asc(name));
}

export async function listSales(salonId: string, f: SaleFilters) {
  const conds: (SQL | undefined)[] = [eq(sales.salonId, salonId)];
  if (f.unpaid) conds.push(gt(sales.amountDue, 0), ne(sales.status, "CANCELLED"));
  else if (f.range) conds.push(gte(sales.createdAt, f.range.start), lt(sales.createdAt, f.range.end));
  if (f.customerId) conds.push(eq(sales.customerId, f.customerId));
  if (f.status) conds.push(eq(sales.status, f.status));
  if (f.place) conds.push(eq(sales.atHome, f.place === "domicile"));
  if (f.employeeId) {
    conds.push(
      sql`exists (select 1 from sale_items si where si.sale_id = "sales"."id" and si.employee_id = ${f.employeeId})`,
    );
  }
  if (f.serviceId) {
    conds.push(
      sql`exists (select 1 from sale_items si where si.sale_id = "sales"."id" and si.service_id = ${f.serviceId})`,
    );
  }
  if (f.method) {
    conds.push(
      sql`exists (select 1 from payments p where p.sale_id = "sales"."id" and p.method = ${f.method} and p.kind = 'PAYMENT')`,
    );
  }
  if (f.q?.trim()) {
    const q = f.q.trim();
    const num = Number(q.replace(/^v-?/i, ""));
    const like = `%${q}%`;
    conds.push(
      or(
        ilike(sales.customerName, like),
        sql`exists (select 1 from customers c where c.id = "sales"."customer_id" and replace(c.phone, ' ', '') like ${`%${q.replace(/\s/g, "")}%`})`,
        Number.isInteger(num) && num > 0 ? eq(sales.number, num) : undefined,
      ),
    );
  }
  const where = and(...conds);
  const page = Math.max(1, f.page ?? 1);
  const [rows, [{ total, sum }]] = await Promise.all([
    db
      .select({
        id: sales.id,
        number: sales.number,
        createdAt: sales.createdAt,
        customerName: sales.customerName,
        total: sales.total,
        refundedAmount: sales.refundedAmount,
        amountDue: sales.amountDue,
        status: sales.status,
        atHome: sales.atHome,
      })
      .from(sales)
      .where(where)
      .orderBy(desc(sales.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({
        total: count(),
        sum: sql`coalesce(sum(case when ${sales.status} <> 'CANCELLED' then ${sales.total} - ${sales.refundedAmount} else 0 end), 0)`.mapWith(
          n,
        ),
      })
      .from(sales)
      .where(where),
  ]);
  const ids = rows.map((r) => r.id);
  const [items, pays] = ids.length
    ? await Promise.all([
        db
          .select({ saleId: saleItems.saleId, name: saleItems.name, employeeName: saleItems.employeeName })
          .from(saleItems)
          .where(inArray(saleItems.saleId, ids)),
        db
          .select({ saleId: payments.saleId, method: payments.method })
          .from(payments)
          .where(and(inArray(payments.saleId, ids), eq(payments.kind, "PAYMENT"))),
      ])
    : [[], []];
  return {
    rows: rows.map((r) => ({
      ...r,
      items: items.filter((i) => i.saleId === r.id),
      methods: [...new Set(pays.filter((p) => p.saleId === r.id).map((p) => p.method))],
    })),
    total,
    sum,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

/** Forfaits vendus ou utilisés dans une vente, pour le suivi remis au client. */
async function saleCards(saleId: string, items: Array<{ customerCardId: string | null }>) {
  const usedIds = items.map((i) => i.customerCardId).filter((v): v is string => !!v);
  return db
    .select({
      id: customerCards.id,
      name: customerCards.name,
      remainingSessions: customerCards.remainingSessions,
      totalSessions: customerCards.totalSessions,
      expiresAt: customerCards.expiresAt,
      shareToken: customerCards.shareToken,
    })
    .from(customerCards)
    .where(
      and(
        eq(customerCards.status, "ACTIVE"),
        usedIds.length
          ? or(eq(customerCards.saleId, saleId), inArray(customerCards.id, usedIds))
          : eq(customerCards.saleId, saleId),
      ),
    )
    .orderBy(asc(customerCards.createdAt));
}

export async function getSaleDetail(salonId: string, saleId: string) {
  const [sale] = await db
    .select({
      sale: sales,
      cashierName: users.fullName,
      customerPhone: customers.phone,
    })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.cashierId))
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .where(and(eq(sales.id, saleId), eq(sales.salonId, salonId)));
  if (!sale) return null;
  const [items, pays, history, cancelledBy] = await Promise.all([
    db.select().from(saleItems).where(eq(saleItems.saleId, saleId)).orderBy(asc(saleItems.createdAt)),
    db
      .select({ payment: payments, userName: users.fullName })
      .from(payments)
      .leftJoin(users, eq(users.id, payments.createdById))
      .where(eq(payments.saleId, saleId))
      .orderBy(asc(payments.createdAt)),
    db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.salonId, salonId), eq(auditLogs.entityType, "sale"), eq(auditLogs.entityId, saleId)))
      .orderBy(asc(auditLogs.createdAt)),
    sale.sale.cancelledById
      ? db.select({ name: users.fullName }).from(users).where(eq(users.id, sale.sale.cancelledById))
      : Promise.resolve([]),
  ]);
  return {
    ...sale.sale,
    cashierName: sale.cashierName,
    customerPhone: sale.customerPhone,
    cancelledByName: cancelledBy[0]?.name ?? null,
    items,
    cards: await saleCards(saleId, items),
    payments: pays.map((p) => ({ ...p.payment, userName: p.userName })),
    history,
  };
}
export type SaleDetail = NonNullable<Awaited<ReturnType<typeof getSaleDetail>>>;

/* ─────────────────────────── Clients ─────────────────────────── */

export async function searchCustomers(salonId: string, q: string, limit = 8) {
  const term = q.trim();
  const digits = term.replace(/\D/g, "");
  const conds: (SQL | undefined)[] = [eq(customers.salonId, salonId), isNull(customers.deletedAt)];
  if (term) {
    conds.push(
      or(
        ilike(sql`${customers.firstName} || ' ' || ${customers.lastName}`, `%${term}%`),
        ilike(sql`${customers.lastName} || ' ' || ${customers.firstName}`, `%${term}%`),
        digits.length >= 2 ? sql`replace(${customers.phone}, ' ', '') like ${`%${digits}%`}` : undefined,
      ),
    );
  }
  return db
    .select({
      id: customers.id,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
      lastVisitAt: customers.lastVisitAt,
    })
    .from(customers)
    .where(and(...conds))
    .orderBy(sql`${customers.lastVisitAt} desc nulls last`, asc(customers.firstName))
    .limit(limit);
}

export async function listCustomers(salonId: string, q: string, page = 1) {
  const term = q.trim();
  const digits = term.replace(/\D/g, "");
  const where = and(
    eq(customers.salonId, salonId),
    isNull(customers.deletedAt),
    term
      ? or(
          ilike(sql`${customers.firstName} || ' ' || ${customers.lastName}`, `%${term}%`),
          digits.length >= 2 ? sql`replace(${customers.phone}, ' ', '') like ${`%${digits}%`}` : undefined,
        )
      : undefined,
  );
  const stats = db
    .select({
      customerId: sales.customerId,
      visits: sql`count(*)`.as("visits"),
      spent: sql`sum(${sales.total} - ${sales.refundedAmount})`.as("spent"),
    })
    .from(sales)
    .where(and(eq(sales.salonId, salonId), sql`${sales.status} <> 'CANCELLED'`))
    .groupBy(sales.customerId)
    .as("st");
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
        lastVisitAt: customers.lastVisitAt,
        visits: sql`coalesce(${stats.visits}, 0)`.mapWith(n),
        spent: sql`coalesce(${stats.spent}, 0)`.mapWith(n),
      })
      .from(customers)
      .leftJoin(stats, eq(stats.customerId, customers.id))
      .where(where)
      .orderBy(sql`${customers.lastVisitAt} desc nulls last`, asc(customers.firstName))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ total: count() }).from(customers).where(where),
  ]);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function getCustomerDetail(salonId: string, id: string) {
  const [customer] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), eq(customers.salonId, salonId), isNull(customers.deletedAt)));
  if (!customer) return null;
  const valid = and(eq(sales.customerId, id), eq(sales.salonId, salonId), sql`${sales.status} <> 'CANCELLED'`);
  const [[agg], favorites, history, upcoming] = await Promise.all([
    db
      .select({
        visits: sql`count(*)`.mapWith(n),
        spent: sql`coalesce(sum(${sales.total} - ${sales.refundedAmount}), 0)`.mapWith(n),
        firstVisit: sql`min(${sales.createdAt})`.mapWith((v) => (v ? new Date(v) : null)),
      })
      .from(sales)
      .where(valid),
    db
      .select({ name: saleItems.name, count: sql`sum(${saleItems.quantity})`.mapWith(n) })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(valid)
      .groupBy(saleItems.name)
      .orderBy(desc(sql`sum(${saleItems.quantity})`))
      .limit(3),
    db
      .select({
        id: sales.id,
        number: sales.number,
        createdAt: sales.createdAt,
        total: sales.total,
        refundedAmount: sales.refundedAmount,
        status: sales.status,
      })
      .from(sales)
      .where(and(eq(sales.customerId, id), eq(sales.salonId, salonId)))
      .orderBy(desc(sales.createdAt))
      .limit(50),
    db
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        status: appointments.status,
        serviceName: services.name,
        employeeName: employees.firstName,
      })
      .from(appointments)
      .leftJoin(services, eq(services.id, appointments.serviceId))
      .leftJoin(employees, eq(employees.id, appointments.employeeId))
      .where(and(eq(appointments.customerId, id), gte(appointments.startsAt, new Date())))
      .orderBy(asc(appointments.startsAt))
      .limit(5),
  ]);
  const ids = history.map((h) => h.id);
  const items = ids.length
    ? await db
        .select({
          saleId: saleItems.saleId,
          name: saleItems.name,
          employeeName: saleItems.employeeName,
          lineTotal: saleItems.lineTotal,
        })
        .from(saleItems)
        .where(inArray(saleItems.saleId, ids))
    : [];
  return {
    customer,
    stats: { ...agg, averageBasket: agg.visits ? Math.round(agg.spent / agg.visits) : 0 },
    favorites,
    history: history.map((h) => ({ ...h, items: items.filter((i) => i.saleId === h.id) })),
    upcoming,
  };
}

/* ─────────────────────────── Employés ─────────────────────────── */

export async function listEmployees(salonId: string) {
  return db
    .select({
      employee: employees,
      userEmail: users.email,
      userRole: users.role,
    })
    .from(employees)
    .leftJoin(users, eq(users.employeeId, employees.id))
    .where(and(eq(employees.salonId, salonId), isNull(employees.deletedAt)))
    .orderBy(asc(employees.status), asc(employees.firstName));
}

export async function getEmployeeDetail(salonId: string, id: string, range: DateRange) {
  const [employee] = await db
    .select()
    .from(employees)
    .where(and(eq(employees.id, id), eq(employees.salonId, salonId), isNull(employees.deletedAt)));
  if (!employee) return null;
  const inRange = and(
    eq(saleItems.employeeId, id),
    sql`${sales.status} <> 'CANCELLED'`,
    gte(sales.createdAt, range.start),
    lt(sales.createdAt, range.end),
  );
  const [[agg], byService, recent, [com]] = await Promise.all([
    db
      .select({
        revenue: sql`coalesce(sum(${saleItems.lineTotal} - ${saleItems.refundedAmount}), 0)`.mapWith(n),
        services: sql`coalesce(sum(${saleItems.quantity}), 0)`.mapWith(n),
        customers: sql`count(distinct ${sales.customerId})`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(inRange),
    db
      .select({
        name: saleItems.name,
        quantity: sql`sum(${saleItems.quantity})`.mapWith(n),
        revenue: sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`.mapWith(n),
        commission: sql`sum(${saleItems.commissionAmount})`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(inRange)
      .groupBy(saleItems.name)
      .orderBy(desc(sql`sum(${saleItems.lineTotal})`)),
    db
      .select({
        saleId: sales.id,
        number: sales.number,
        createdAt: sales.createdAt,
        customerName: sales.customerName,
        name: saleItems.name,
        lineTotal: saleItems.lineTotal,
        refundedAmount: saleItems.refundedAmount,
        commissionAmount: saleItems.commissionAmount,
        status: sales.status,
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(and(eq(saleItems.employeeId, id), gte(sales.createdAt, range.start), lt(sales.createdAt, range.end)))
      .orderBy(desc(sales.createdAt))
      .limit(30),
    db
      .select({
        total: sql`coalesce(sum(${commissions.amount}), 0)`.mapWith(n),
        pending:
          sql`coalesce(sum(case when ${commissions.status} = 'PENDING' then ${commissions.amount} else 0 end), 0)`.mapWith(
            n,
          ),
        paid: sql`coalesce(sum(case when ${commissions.status} = 'PAID' then ${commissions.amount} else 0 end), 0)`.mapWith(
          n,
        ),
      })
      .from(commissions)
      .where(
        and(
          eq(commissions.employeeId, id),
          sql`${commissions.status} <> 'CANCELLED'`,
          gte(commissions.createdAt, range.start),
          lt(commissions.createdAt, range.end),
        ),
      ),
  ]);
  return { employee, stats: agg, byService, recent, commissions: com };
}

/* ─────────────────────────── Prestations ─────────────────────────── */

export async function listServicesAdmin(salonId: string) {
  const [categories, rows, sold] = await Promise.all([
    db
      .select()
      .from(serviceCategories)
      .where(eq(serviceCategories.salonId, salonId))
      .orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.name)),
    db
      .select()
      .from(services)
      .where(and(eq(services.salonId, salonId), isNull(services.deletedAt)))
      .orderBy(asc(services.sortOrder), asc(services.name)),
    db
      .select({ serviceId: saleItems.serviceId, count: sql`sum(${saleItems.quantity})`.mapWith(n) })
      .from(saleItems)
      .where(eq(saleItems.salonId, salonId))
      .groupBy(saleItems.serviceId),
  ]);
  const soldMap = new Map(sold.map((s) => [s.serviceId, s.count]));
  return { categories, services: rows.map((s) => ({ ...s, soldCount: soldMap.get(s.id) ?? 0 })) };
}

/* ─────────────────────────── Dépenses ─────────────────────────── */

export async function listExpenseCategories(salonId: string) {
  return db
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.salonId, salonId))
    .orderBy(asc(expenseCategories.sortOrder));
}

export async function listExpenses(
  salonId: string,
  f: { from: string; to: string; categoryId?: string; page?: number; createdById?: string },
) {
  const where = and(
    eq(expenses.salonId, salonId),
    isNull(expenses.deletedAt),
    gte(expenses.date, f.from),
    lt(expenses.date, f.to),
    f.categoryId ? eq(expenses.categoryId, f.categoryId) : undefined,
    f.createdById ? eq(expenses.createdById, f.createdById) : undefined,
  );
  const page = Math.max(1, f.page ?? 1);
  const [rows, [{ total, sum }]] = await Promise.all([
    db
      .select({
        id: expenses.id,
        amount: expenses.amount,
        date: expenses.date,
        description: expenses.description,
        paymentMethod: expenses.paymentMethod,
        paidFromRegister: expenses.paidFromRegister,
        attachmentId: expenses.attachmentId,
        categoryName: expenseCategories.name,
        userName: users.fullName,
        createdAt: expenses.createdAt,
      })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
      .leftJoin(users, eq(users.id, expenses.createdById))
      .where(where)
      .orderBy(desc(expenses.date), desc(expenses.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ total: count(), sum: sql`coalesce(sum(${expenses.amount}), 0)`.mapWith(n) })
      .from(expenses)
      .where(where),
  ]);
  // Achats de marchandise : ce que chaque dépense a fait entrer en stock.
  const stockRows = rows.length
    ? await db
        .select({
          expenseId: stockMovements.expenseId,
          productName: products.name,
          quantity: stockMovements.quantity,
        })
        .from(stockMovements)
        .innerJoin(products, eq(products.id, stockMovements.productId))
        .where(
          and(
            eq(stockMovements.type, "PURCHASE"),
            inArray(
              stockMovements.expenseId,
              rows.map((r) => r.id),
            ),
          ),
        )
    : [];
  const withStock = rows.map((r) => ({
    ...r,
    stock: stockRows
      .filter((m) => m.expenseId === r.id)
      .map((m) => ({ productName: m.productName, quantity: m.quantity })),
  }));
  return { rows: withStock, total, sum, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/* ─────────────────────────── Rendez-vous ─────────────────────────── */

export async function listAppointments(salonId: string, range: DateRange, employeeId?: string) {
  return db
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      durationMinutes: appointments.durationMinutes,
      status: appointments.status,
      notes: appointments.notes,
      atHome: appointments.atHome,
      address: appointments.address,
      saleId: appointments.saleId,
      saleNumber: sales.number,
      customerId: appointments.customerId,
      serviceId: appointments.serviceId,
      employeeId: appointments.employeeId,
      customerFirstName: customers.firstName,
      customerLastName: customers.lastName,
      customerPhone: customers.phone,
      serviceName: services.name,
      servicePrice: services.price,
      employeeName: employees.firstName,
      employeeColor: employees.color,
    })
    .from(appointments)
    .leftJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(services, eq(services.id, appointments.serviceId))
    .leftJoin(employees, eq(employees.id, appointments.employeeId))
    .leftJoin(sales, eq(sales.id, appointments.saleId))
    .where(
      and(
        eq(appointments.salonId, salonId),
        gte(appointments.startsAt, range.start),
        lt(appointments.startsAt, range.end),
        employeeId ? eq(appointments.employeeId, employeeId) : undefined,
      ),
    )
    .orderBy(asc(appointments.startsAt));
}
export async function getCustomerBrief(salonId: string, id: string) {
  const [row] = await db
    .select({
      id: customers.id,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
      lastVisitAt: customers.lastVisitAt,
    })
    .from(customers)
    .where(and(eq(customers.id, id), eq(customers.salonId, salonId), isNull(customers.deletedAt)));
  return row ?? null;
}

export type AppointmentRow = Awaited<ReturnType<typeof listAppointments>>[number];

export async function getAppointment(salonId: string, id: string) {
  const [row] = await db
    .select({ appointment: appointments, customer: customers })
    .from(appointments)
    .leftJoin(customers, eq(customers.id, appointments.customerId))
    .where(and(eq(appointments.id, id), eq(appointments.salonId, salonId)));
  return row ?? null;
}

export async function getSalonProfile(salonId: string) {
  const [row] = await db.select().from(salons).where(eq(salons.id, salonId));
  return row ?? null;
}

/* ─────────────────────────── Audit ─────────────────────────── */

/** Opérations sensibles de caisse (anti-fraude) : ce que le propriétaire surveille en priorité. */
export const CONTROL_ACTIONS = [
  "sale.cancel",
  "sale.refund",
  "sale.discount",
  "sale.price_override",
  "sale.gift",
  "pin.failed",
  "expense.delete",
];

export async function listAuditLogs(salonId: string, page = 1, actions?: string[]) {
  const where = and(eq(auditLogs.salonId, salonId), actions ? inArray(auditLogs.action, actions) : undefined);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(auditLogs)
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(50)
      .offset((page - 1) * 50),
    db.select({ total: count() }).from(auditLogs).where(where),
  ]);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / 50)) };
}

export async function listUsers(salonId: string) {
  return db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      employeeId: users.employeeId,
      lastLoginAt: users.lastLoginAt,
      hasPin: sql<boolean>`${users.pinHash} is not null`,
      employeeName: employees.firstName,
    })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(eq(users.salonId, salonId))
    .orderBy(asc(users.role), asc(users.fullName));
}
