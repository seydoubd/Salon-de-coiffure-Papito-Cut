import "server-only";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import type { DateRange } from "@/lib/domain/dates";
import { db, type Executor } from "@/server/db";
import {
  cashRegisters,
  commissions,
  customers,
  employees,
  expenseCategories,
  expenses,
  payments,
  saleItems,
  sales,
} from "@/server/db/schema";
import { toYmd } from "@/lib/domain/dates";

export type Scope = { salonId: string; tz: string; db?: Executor };

const n = (v: unknown) => Number(v ?? 0);

function saleWindow(salonId: string, range: DateRange) {
  return and(
    eq(sales.salonId, salonId),
    ne(sales.status, "CANCELLED"),
    gte(sales.createdAt, range.start),
    lt(sales.createdAt, range.end),
  );
}

/** Indicateurs de synthèse d'une période. CA = ventes non annulées, nettes des remboursements. */
export async function getSummary({ salonId, tz, db: x = db }: Scope, range: DateRange) {
  const [salesAgg] = await x
    .select({
      revenue: sql`coalesce(sum(${sales.total} - ${sales.refundedAmount}), 0)`.mapWith(n),
      discounts: sql`coalesce(sum(${sales.discountAmount}), 0)`.mapWith(n),
      salesCount: sql`count(*)`.mapWith(n),
      customers: sql`count(distinct coalesce(${sales.customerId}::text, ${sales.id}::text))`.mapWith(n),
    })
    .from(sales)
    .where(saleWindow(salonId, range));
  const [itemsAgg] = await x
    .select({ services: sql`coalesce(sum(${saleItems.quantity}), 0)`.mapWith(n) })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(and(saleWindow(salonId, range), eq(saleItems.itemType, "SERVICE")));
  const [expAgg] = await x
    .select({ expenses: sql`coalesce(sum(${expenses.amount}), 0)`.mapWith(n) })
    .from(expenses)
    .where(
      and(
        eq(expenses.salonId, salonId),
        isNull(expenses.deletedAt),
        gte(expenses.date, toYmd(range.start, tz)),
        lt(expenses.date, toYmd(range.end, tz)),
      ),
    );
  const [comAgg] = await x
    .select({ commissions: sql`coalesce(sum(${commissions.amount}), 0)`.mapWith(n) })
    .from(commissions)
    .where(
      and(
        eq(commissions.salonId, salonId),
        ne(commissions.status, "CANCELLED"),
        gte(commissions.createdAt, range.start),
        lt(commissions.createdAt, range.end),
      ),
    );
  const revenue = salesAgg.revenue;
  return {
    revenue,
    salesCount: salesAgg.salesCount,
    customers: salesAgg.customers,
    services: itemsAgg.services,
    discounts: salesAgg.discounts,
    expenses: expAgg.expenses,
    commissions: comAgg.commissions,
    profit: revenue - expAgg.expenses,
    averageBasket: salesAgg.salesCount ? Math.round(revenue / salesAgg.salesCount) : 0,
  };
}

export async function getRevenueSeries(
  { salonId, tz, db: x = db }: Scope,
  range: DateRange,
  granularity: "day" | "month",
) {
  const bucket = sql`to_char(date_trunc(${granularity}, ${sales.createdAt} at time zone ${tz}), ${
    granularity === "day" ? "YYYY-MM-DD" : "YYYY-MM"
  })`;
  const rows = await x
    .select({
      bucket: bucket.mapWith(String),
      revenue: sql`sum(${sales.total} - ${sales.refundedAmount})`.mapWith(n),
      count: sql`count(*)`.mapWith(n),
    })
    .from(sales)
    .where(saleWindow(salonId, range))
    // Regroupement par position : l'expression est paramétrée (fuseau horaire).
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows;
}

export async function getRevenueByService({ salonId, db: x = db }: Scope, range: DateRange, limit = 50) {
  return (
    x
      .select({
        name: saleItems.name,
        category: sql`coalesce(${saleItems.categoryName}, 'Autres')`.mapWith(String),
        quantity: sql`sum(${saleItems.quantity})`.mapWith(n),
        revenue: sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      // Les produits de la boutique ont leur propre rapport (marge, stock).
      .where(and(saleWindow(salonId, range), ne(saleItems.itemType, "PRODUCT")))
      .groupBy(saleItems.name, saleItems.categoryName)
      .orderBy(desc(sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`))
      .limit(limit)
  );
}

export async function getRevenueByCategory({ salonId, db: x = db }: Scope, range: DateRange) {
  const cat = sql`coalesce(${saleItems.categoryName}, 'Autres')`;
  return x
    .select({
      category: cat.mapWith(String),
      quantity: sql`sum(${saleItems.quantity})`.mapWith(n),
      revenue: sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`.mapWith(n),
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(saleWindow(salonId, range))
    .groupBy(cat)
    .orderBy(desc(sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`));
}

/** CA, prestations, clients et commissions par coiffeur. */
export async function getEmployeePerformance({ salonId, db: x = db }: Scope, range: DateRange) {
  const perf = await x
    .select({
      employeeId: saleItems.employeeId,
      revenue: sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`.mapWith(n),
      services: sql`sum(${saleItems.quantity})`.mapWith(n),
      customers: sql`count(distinct coalesce(${sales.customerId}::text, ${sales.id}::text))`.mapWith(n),
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    // Les ventes de cartes ne sont attribuées à aucun coiffeur : les séances le sont.
    .where(and(saleWindow(salonId, range), eq(saleItems.itemType, "SERVICE")))
    .groupBy(saleItems.employeeId);
  const com = await x
    .select({
      employeeId: commissions.employeeId,
      total: sql`sum(${commissions.amount})`.mapWith(n),
      pending: sql`sum(case when ${commissions.status} = 'PENDING' then ${commissions.amount} else 0 end)`.mapWith(n),
    })
    .from(commissions)
    .where(
      and(
        eq(commissions.salonId, salonId),
        ne(commissions.status, "CANCELLED"),
        gte(commissions.createdAt, range.start),
        lt(commissions.createdAt, range.end),
      ),
    )
    .groupBy(commissions.employeeId);
  const staff = await x
    .select()
    .from(employees)
    .where(and(eq(employees.salonId, salonId), isNull(employees.deletedAt)))
    .orderBy(employees.firstName);
  const perfMap = new Map(perf.map((p) => [p.employeeId, p]));
  const comMap = new Map(com.map((c) => [c.employeeId, c]));
  const rows = staff.map((e) => ({
    employee: e,
    revenue: perfMap.get(e.id)?.revenue ?? 0,
    services: perfMap.get(e.id)?.services ?? 0,
    customers: perfMap.get(e.id)?.customers ?? 0,
    commissions: comMap.get(e.id)?.total ?? 0,
    pendingCommissions: comMap.get(e.id)?.pending ?? 0,
  }));
  const unassigned = perfMap.get(null);
  return { rows: rows.sort((a, b) => b.revenue - a.revenue), unassignedRevenue: unassigned?.revenue ?? 0 };
}

/** Encaissements par moyen de paiement (remboursements déduits) sur les ventes non annulées. */
export async function getPaymentsByMethod({ salonId, db: x = db }: Scope, range: DateRange) {
  return x
    .select({
      method: payments.method,
      amount: sql`sum(${payments.amount})`.mapWith(n),
      count: sql`count(*) filter (where ${payments.kind} = 'PAYMENT')`.mapWith(n),
    })
    .from(payments)
    .innerJoin(sales, eq(sales.id, payments.saleId))
    .where(
      and(
        eq(payments.salonId, salonId),
        ne(sales.status, "CANCELLED"),
        gte(payments.createdAt, range.start),
        lt(payments.createdAt, range.end),
      ),
    )
    .groupBy(payments.method)
    .orderBy(desc(sql`sum(${payments.amount})`));
}

export async function getExpensesByCategory({ salonId, tz, db: x = db }: Scope, range: DateRange) {
  return x
    .select({
      category: expenseCategories.name,
      code: expenseCategories.code,
      amount: sql`sum(${expenses.amount})`.mapWith(n),
      count: sql`count(*)`.mapWith(n),
    })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .where(
      and(
        eq(expenses.salonId, salonId),
        isNull(expenses.deletedAt),
        gte(expenses.date, toYmd(range.start, tz)),
        lt(expenses.date, toYmd(range.end, tz)),
      ),
    )
    .groupBy(expenseCategories.name, expenseCategories.code)
    .orderBy(desc(sql`sum(${expenses.amount})`));
}

export async function getExpensesByMethod({ salonId, tz, db: x = db }: Scope, range: DateRange) {
  return x
    .select({ method: expenses.paymentMethod, amount: sql`sum(${expenses.amount})`.mapWith(n) })
    .from(expenses)
    .where(
      and(
        eq(expenses.salonId, salonId),
        isNull(expenses.deletedAt),
        gte(expenses.date, toYmd(range.start, tz)),
        lt(expenses.date, toYmd(range.end, tz)),
      ),
    )
    .groupBy(expenses.paymentMethod);
}

/** Clients nouveaux (première visite dans la période) vs récurrents. */
export async function getCustomerStats({ salonId, db: x = db }: Scope, range: DateRange) {
  const firstVisits = x
    .select({
      customerId: sales.customerId,
      firstAt: sql`min(${sales.createdAt})`.as("first_at"),
    })
    .from(sales)
    .where(and(eq(sales.salonId, salonId), ne(sales.status, "CANCELLED"), sql`${sales.customerId} is not null`))
    .groupBy(sales.customerId)
    .as("fv");
  const rows = await x
    .select({
      customerId: sales.customerId,
      firstAt: firstVisits.firstAt,
      visits: sql`count(*)`.mapWith(n),
      spent: sql`sum(${sales.total} - ${sales.refundedAmount})`.mapWith(n),
    })
    .from(sales)
    .innerJoin(firstVisits, eq(firstVisits.customerId, sales.customerId))
    .where(saleWindow(salonId, range))
    .groupBy(sales.customerId, firstVisits.firstAt);
  let newCount = 0;
  let returning = 0;
  for (const r of rows) {
    const first = new Date(String(r.firstAt));
    if (first >= range.start) newCount++;
    else returning++;
  }
  const [anon] = await x
    .select({ count: sql`count(*)`.mapWith(n) })
    .from(sales)
    .where(and(saleWindow(salonId, range), sql`${sales.customerId} is null`));
  const top = await x
    .select({
      id: customers.id,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
      visits: sql`count(*)`.mapWith(n),
      spent: sql`sum(${sales.total} - ${sales.refundedAmount})`.mapWith(n),
    })
    .from(sales)
    .innerJoin(customers, eq(customers.id, sales.customerId))
    .where(saleWindow(salonId, range))
    .groupBy(customers.id)
    .orderBy(desc(sql`sum(${sales.total} - ${sales.refundedAmount})`))
    .limit(10);
  const identified = rows.length;
  const totalSpent = rows.reduce((a, r) => a + r.spent, 0);
  const totalVisits = rows.reduce((a, r) => a + r.visits, 0);
  return {
    identified,
    newCount,
    returning,
    anonymousSales: anon.count,
    averageBasket: totalVisits ? Math.round(totalSpent / totalVisits) : 0,
    top,
  };
}

export async function getRecentSales({ salonId, db: x = db }: Scope, limit = 8, employeeId?: string) {
  const recent = await x
    .select({
      id: sales.id,
      number: sales.number,
      createdAt: sales.createdAt,
      customerName: sales.customerName,
      total: sales.total,
      status: sales.status,
    })
    .from(sales)
    .where(
      and(
        eq(sales.salonId, salonId),
        employeeId
          ? sql`exists (select 1 from sale_items si where si.sale_id = "sales"."id" and si.employee_id = ${employeeId})`
          : undefined,
      ),
    )
    .orderBy(desc(sales.createdAt))
    .limit(limit);
  if (!recent.length) return [];
  const ids = recent.map((r) => r.id);
  const [items, pays] = await Promise.all([
    x
      .select({
        saleId: saleItems.saleId,
        name: saleItems.name,
        employeeName: saleItems.employeeName,
        quantity: saleItems.quantity,
      })
      .from(saleItems)
      .where(inArray(saleItems.saleId, ids)),
    x
      .select({ saleId: payments.saleId, method: payments.method })
      .from(payments)
      .where(and(inArray(payments.saleId, ids), eq(payments.kind, "PAYMENT"))),
  ]);
  return recent.map((s) => ({
    ...s,
    items: items.filter((i) => i.saleId === s.id),
    methods: [...new Set(pays.filter((p) => p.saleId === s.id).map((p) => p.method))],
  }));
}

export async function getCurrentCash({ salonId, db: x = db }: Scope) {
  const [reg] = await x
    .select({
      id: cashRegisters.id,
      openingFloat: cashRegisters.openingFloat,
      openedAt: cashRegisters.openedAt,
      movements:
        sql`coalesce((select sum(cm.amount) from cash_movements cm where cm.cash_register_id = "cash_registers"."id"), 0)`.mapWith(
          n,
        ),
    })
    .from(cashRegisters)
    .where(and(eq(cashRegisters.salonId, salonId), eq(cashRegisters.status, "OPEN")));
  if (!reg) return null;
  return {
    id: reg.id,
    openedAt: reg.openedAt,
    openingFloat: reg.openingFloat,
    expected: reg.openingFloat + reg.movements,
  };
}

/** Évolution mensuelle CA / dépenses sur les N derniers mois (inclus le mois courant). */
export async function getMonthlyEvolution({ salonId, tz, db: x = db }: Scope, range: DateRange) {
  const revenue = await getRevenueSeries({ salonId, tz, db: x }, range, "month");
  const expenseBucket = sql`to_char(${expenses.date}, 'YYYY-MM')`;
  const exp = await x
    .select({ bucket: expenseBucket.mapWith(String), amount: sql`sum(${expenses.amount})`.mapWith(n) })
    .from(expenses)
    .where(
      and(
        eq(expenses.salonId, salonId),
        isNull(expenses.deletedAt),
        gte(expenses.date, toYmd(range.start, tz)),
        lt(expenses.date, toYmd(range.end, tz)),
      ),
    )
    .groupBy(expenseBucket)
    .orderBy(expenseBucket);
  return { revenue, expenses: exp };
}

/** Totaux bruts pour le compte de résultat. */
export async function getIncomeBreakdown({ salonId, db: x = db }: Scope, range: DateRange) {
  const [agg] = await x
    .select({
      gross: sql`coalesce(sum(${sales.subtotal}), 0)`.mapWith(n),
      discounts: sql`coalesce(sum(${sales.discountAmount}), 0)`.mapWith(n),
      refunds: sql`coalesce(sum(${sales.refundedAmount}), 0)`.mapWith(n),
      net: sql`coalesce(sum(${sales.total} - ${sales.refundedAmount}), 0)`.mapWith(n),
      unpaid: sql`coalesce(sum(${sales.amountDue}), 0)`.mapWith(n),
    })
    .from(sales)
    .where(saleWindow(salonId, range));
  const [pending] = await x
    .select({ amount: sql`coalesce(sum(${commissions.amount}), 0)`.mapWith(n) })
    .from(commissions)
    .where(
      and(
        eq(commissions.salonId, salonId),
        eq(commissions.status, "PENDING"),
        gte(commissions.createdAt, range.start),
        lt(commissions.createdAt, range.end),
      ),
    );
  return { ...agg, pendingCommissions: pending.amount };
}

/** Bonus des clients (hors chiffre d'affaires) et gestes offerts, sur une période ou une journée de caisse. */
export async function getTipsAndGifts(
  { salonId, db: x = db }: Omit<Scope, "tz"> & { tz?: string },
  where: { range: DateRange } | { cashRegisterId: string },
) {
  const window =
    "range" in where
      ? saleWindow(salonId, where.range)
      : and(eq(sales.salonId, salonId), ne(sales.status, "CANCELLED"), eq(sales.cashRegisterId, where.cashRegisterId));
  const [[tips], [gifts], [loyalty], [loyaltyCommissions]] = await Promise.all([
    x
      .select({
        amount: sql`coalesce(sum(${sales.tipAmount}), 0)`.mapWith(n),
        count: sql`count(*) filter (where ${sales.tipAmount} > 0)`.mapWith(n),
      })
      .from(sales)
      .where(window),
    x
      .select({
        value: sql`coalesce(sum(${saleItems.offeredValue}), 0)`.mapWith(n),
        count: sql`coalesce(sum(${saleItems.quantity}), 0)`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(and(window, sql`${saleItems.offeredValue} > 0`)),
    x
      .select({
        value: sql`coalesce(sum(${saleItems.loyaltyDiscount}), 0)`.mapWith(n),
        count: sql`count(*)`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(and(window, sql`${saleItems.loyaltyDiscount} > 0`)),
    // Commissions réellement dues (les reprises de remboursement sont des lignes négatives).
    x
      .select({ amount: sql`coalesce(sum(${commissions.amount}), 0)`.mapWith(n) })
      .from(commissions)
      .innerJoin(saleItems, eq(saleItems.id, commissions.saleItemId))
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(and(window, sql`${saleItems.loyaltyDiscount} > 0`, ne(commissions.status, "CANCELLED"))),
  ]);
  return {
    tips: tips.amount,
    tipsCount: tips.count,
    giftsValue: gifts.value,
    giftsCount: gifts.count,
    loyaltyValue: loyalty.value,
    loyaltyCommissions: loyaltyCommissions.amount,
    loyaltyCount: loyalty.count,
  };
}

/**
 * Encaissements d'une journée de caisse par moyen de paiement (Espèces, Wave, Orange Money, Carte),
 * avec le détail des paiements hors espèces, qui n'entrent pas dans le tiroir.
 */
export async function getRegisterPayments(
  { salonId, db: x = db }: Omit<Scope, "tz"> & { tz?: string },
  cashRegisterId: string,
) {
  const window = and(
    eq(sales.salonId, salonId),
    ne(sales.status, "CANCELLED"),
    eq(sales.cashRegisterId, cashRegisterId),
  );
  const [byMethod, digital] = await Promise.all([
    x
      .select({
        method: payments.method,
        amount: sql`sum(${payments.amount})`.mapWith(n),
        count: sql`count(*) filter (where ${payments.kind} = 'PAYMENT')`.mapWith(n),
      })
      .from(payments)
      .innerJoin(sales, eq(sales.id, payments.saleId))
      .where(window)
      .groupBy(payments.method),
    x
      .select({
        id: payments.id,
        method: payments.method,
        kind: payments.kind,
        amount: payments.amount,
        reference: payments.reference,
        createdAt: payments.createdAt,
        saleId: sales.id,
        saleNumber: sales.number,
        customerName: sql<
          string | null
        >`coalesce(nullif(trim(concat_ws(' ', ${customers.firstName}, ${customers.lastName})), ''), ${sales.customerName})`,
      })
      .from(payments)
      .innerJoin(sales, eq(sales.id, payments.saleId))
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(and(window, ne(payments.method, "CASH")))
      .orderBy(desc(payments.createdAt)),
  ]);
  return { byMethod, digital };
}
