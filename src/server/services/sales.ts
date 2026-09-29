import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { computeCart } from "@/lib/domain/cart";
import { computeCommission, resolveCommissionRate } from "@/lib/domain/commissions";
import { allocateProportionally, applyRate } from "@/lib/domain/money";
import { cashPortion, settlePayments } from "@/lib/domain/payments";
import { formatSaleNumber, fullName } from "@/lib/format";
import {
  appointments,
  cashMovements,
  commissions,
  counters,
  customers,
  employees,
  payments,
  saleItems,
  sales,
  serviceCategories,
  services,
} from "@/server/db/schema";
import { audit } from "./audit";
import { getOpenRegisterRow } from "./cash";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";
import {
  cancelSaleSchema,
  correctSaleSchema,
  createSaleSchema,
  refundSaleSchema,
} from "@/lib/validators/sales";

export type CreateSaleInput = z.input<typeof createSaleSchema>;

async function nextCounter(ctx: ServiceContext, key: string): Promise<number> {
  const [row] = await ctx.db
    .insert(counters)
    .values({ salonId: ctx.salonId, key, value: 1 })
    .onConflictDoUpdate({
      target: [counters.salonId, counters.key],
      set: { value: sql`${counters.value} + 1` },
    })
    .returning({ value: counters.value });
  return row.value;
}

/**
 * Enregistre une vente complète : lignes (prix figés), attribution des coiffeurs,
 * réduction répartie, paiements, commissions, mouvement de caisse, historique client.
 * Doit être appelé dans une transaction.
 */
export async function createSale(ctx: ServiceContext, raw: CreateSaleInput, opts: EffectiveAt = {}) {
  const input = createSaleSchema.parse(raw);
  const at = opts.at ?? new Date();
  const stamp = { createdAt: at };

  const register = await getOpenRegisterRow(ctx);
  if (!register) throw new DomainError("La caisse est fermée. Ouvrez la caisse avant d'encaisser.");

  // Prestations : le prix vient toujours de la base, jamais du client.
  const serviceIds = [...new Set(input.items.map((i) => i.serviceId))];
  const serviceRows = await ctx.db
    .select({
      id: services.id,
      name: services.name,
      price: services.price,
      commissionRate: services.commissionRate,
      isActive: services.isActive,
      categoryName: serviceCategories.name,
    })
    .from(services)
    .leftJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
    .where(and(eq(services.salonId, ctx.salonId), inArray(services.id, serviceIds), isNull(services.deletedAt)));
  const serviceMap = new Map(serviceRows.map((s) => [s.id, s]));
  for (const id of serviceIds) {
    const s = serviceMap.get(id);
    if (!s) throw new DomainError("Une prestation du panier n'existe plus.");
    if (!s.isActive) throw new DomainError(`La prestation « ${s.name} » est désactivée.`);
  }

  const employeeIds = [...new Set(input.items.map((i) => i.employeeId).filter((v): v is string => !!v))];
  const employeeRows = employeeIds.length
    ? await ctx.db
        .select()
        .from(employees)
        .where(
          and(eq(employees.salonId, ctx.salonId), inArray(employees.id, employeeIds), isNull(employees.deletedAt)),
        )
    : [];
  const employeeMap = new Map(employeeRows.map((e) => [e.id, e]));
  for (const id of employeeIds) {
    if (!employeeMap.has(id)) throw new DomainError("Un coiffeur sélectionné est introuvable.");
  }

  let customerName: string | null = null;
  if (input.customerId) {
    const [c] = await ctx.db
      .select()
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)));
    if (!c) throw new DomainError("Cliente introuvable.");
    customerName = fullName(c);
  }

  const lines = input.items.map((item) => ({ ...item, service: serviceMap.get(item.serviceId)! }));
  const totals = computeCart(
    lines.map((l) => ({ unitPrice: l.service.price, quantity: l.quantity })),
    input.discount,
  );
  const settled = settlePayments(totals.total, input.payments);

  const number = await nextCounter(ctx, "sale");
  const [sale] = await ctx.db
    .insert(sales)
    .values({
      salonId: ctx.salonId,
      number,
      customerId: input.customerId ?? null,
      customerName,
      cashierId: ctx.userId,
      cashRegisterId: register.id,
      appointmentId: input.appointmentId ?? null,
      subtotal: totals.subtotal,
      discountType: input.discount && totals.discountAmount > 0 ? input.discount.type : null,
      discountValue: input.discount && totals.discountAmount > 0 ? input.discount.value : 0,
      discountAmount: totals.discountAmount,
      total: totals.total,
      note: input.note ?? null,
      ...stamp,
      updatedAt: at,
    })
    .returning();

  const itemValues = lines.map((l, i) => {
    const employee = l.employeeId ? employeeMap.get(l.employeeId)! : null;
    const rate = resolveCommissionRate(employee, l.service.commissionRate);
    const lineTotal = totals.lines[i].lineTotal;
    return {
      saleId: sale.id,
      salonId: ctx.salonId,
      serviceId: l.service.id,
      name: l.service.name,
      categoryName: l.service.categoryName,
      unitPrice: l.service.price,
      quantity: l.quantity,
      lineSubtotal: totals.lines[i].lineSubtotal,
      discountAmount: totals.lines[i].discountAmount,
      lineTotal,
      employeeId: employee?.id ?? null,
      employeeName: employee ? fullName(employee) : null,
      commissionRate: rate,
      commissionAmount: computeCommission(lineTotal, rate),
      ...stamp,
    };
  });
  const insertedItems = await ctx.db.insert(saleItems).values(itemValues).returning();

  const commissionValues = insertedItems
    .filter((it) => it.employeeId && it.commissionAmount !== 0)
    .map((it) => ({
      salonId: ctx.salonId,
      saleItemId: it.id,
      employeeId: it.employeeId!,
      baseAmount: it.lineTotal,
      rate: it.commissionRate,
      amount: it.commissionAmount,
      ...stamp,
    }));
  if (commissionValues.length) await ctx.db.insert(commissions).values(commissionValues);

  if (settled.length) {
    await ctx.db.insert(payments).values(
      settled.map((p) => ({
        saleId: sale.id,
        salonId: ctx.salonId,
        method: p.method,
        amount: p.amount,
        amountReceived: p.amountReceived,
        changeGiven: p.changeGiven,
        reference: p.reference,
        createdById: ctx.userId,
        ...stamp,
      })),
    );
  }

  const cash = cashPortion(settled);
  if (cash > 0) {
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "SALE",
      amount: cash,
      description: `Vente ${formatSaleNumber(number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
      ...stamp,
    });
  }

  if (input.customerId) {
    await ctx.db
      .update(customers)
      .set({ lastVisitAt: sql`greatest(coalesce(${customers.lastVisitAt}, ${at.toISOString()}::timestamptz), ${at.toISOString()}::timestamptz)` })
      .where(eq(customers.id, input.customerId));
  }

  if (input.appointmentId) {
    await ctx.db
      .update(appointments)
      .set({ status: "COMPLETED", saleId: sale.id })
      .where(and(eq(appointments.id, input.appointmentId), eq(appointments.salonId, ctx.salonId)));
  }

  await audit(ctx, "sale.create", "sale", sale.id, { number, total: totals.total }, at);

  return { id: sale.id, number, total: totals.total };
}

async function loadSaleForUpdate(ctx: ServiceContext, saleId: string) {
  const [sale] = await ctx.db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.salonId, ctx.salonId)))
    .for("update");
  if (!sale) throw new DomainError("Transaction introuvable.");
  return sale;
}

/** Annulation complète d'une vente (jamais de suppression). */
export async function cancelSale(ctx: ServiceContext, raw: z.input<typeof cancelSaleSchema>) {
  const input = cancelSaleSchema.parse(raw);
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Cette vente est déjà annulée.");
  if (sale.refundedAmount > 0) {
    throw new DomainError("Cette vente a déjà été remboursée en partie : utilisez le remboursement.");
  }

  const salePayments = await ctx.db.select().from(payments).where(eq(payments.saleId, sale.id));
  const cash = cashPortion(salePayments.filter((p) => p.kind === "PAYMENT"));
  if (cash > 0) {
    const register = await getOpenRegisterRow(ctx);
    if (!register) throw new DomainError("Ouvrez la caisse pour rendre les espèces de cette vente.");
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "CANCELLATION",
      amount: -cash,
      description: `Annulation ${formatSaleNumber(sale.number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
    });
  }

  await ctx.db
    .update(sales)
    .set({ status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: input.reason })
    .where(eq(sales.id, sale.id));

  await reverseCommissions(ctx, sale.id);

  await ctx.db
    .update(appointments)
    .set({ status: "ARRIVED", saleId: null })
    .where(and(eq(appointments.saleId, sale.id), eq(appointments.salonId, ctx.salonId)));

  await audit(ctx, "sale.cancel", "sale", sale.id, { number: sale.number, total: sale.total, reason: input.reason });
}

/** Annule les commissions en attente et compense celles déjà payées. */
async function reverseCommissions(ctx: ServiceContext, saleId: string, saleItemIds?: string[]) {
  const items = await ctx.db
    .select({ id: saleItems.id })
    .from(saleItems)
    .where(and(eq(saleItems.saleId, saleId), saleItemIds ? inArray(saleItems.id, saleItemIds) : undefined));
  const ids = items.map((i) => i.id);
  if (!ids.length) return;
  const rows = await ctx.db
    .select()
    .from(commissions)
    .where(and(inArray(commissions.saleItemId, ids), ne(commissions.status, "CANCELLED")));
  const pending = rows.filter((r) => r.status === "PENDING").map((r) => r.id);
  if (pending.length) {
    await ctx.db.update(commissions).set({ status: "CANCELLED" }).where(inArray(commissions.id, pending));
  }
  const paid = rows.filter((r) => r.status === "PAID");
  if (paid.length) {
    await ctx.db.insert(commissions).values(
      paid.map((r) => ({
        salonId: ctx.salonId,
        saleItemId: r.saleItemId,
        employeeId: r.employeeId,
        baseAmount: -r.baseAmount,
        rate: r.rate,
        amount: -r.amount,
      })),
    );
  }
}

/** Remboursement partiel ou total. */
export async function refundSale(ctx: ServiceContext, raw: z.input<typeof refundSaleSchema>) {
  const input = refundSaleSchema.parse(raw);
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Impossible de rembourser une vente annulée.");
  const refundable = sale.total - sale.refundedAmount;
  if (refundable <= 0) throw new DomainError("Cette vente est déjà entièrement remboursée.");
  if (input.amount > refundable) {
    throw new DomainError(`Le remboursement ne peut pas dépasser ${refundable}.`);
  }

  if (input.method === "CASH") {
    const register = await getOpenRegisterRow(ctx);
    if (!register) throw new DomainError("Ouvrez la caisse pour rembourser en espèces.");
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "REFUND",
      amount: -input.amount,
      description: `Remboursement ${formatSaleNumber(sale.number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
    });
  }

  await ctx.db.insert(payments).values({
    saleId: sale.id,
    salonId: ctx.salonId,
    kind: "REFUND",
    method: input.method,
    amount: -input.amount,
    reference: input.reason,
    createdById: ctx.userId,
  });

  // Répartition du remboursement sur les lignes (au prorata du restant).
  const items = await ctx.db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
  const allocations = allocateProportionally(
    input.amount,
    items.map((i) => i.lineTotal - i.refundedAmount),
  );
  for (const [idx, item] of items.entries()) {
    const part = allocations[idx];
    if (part <= 0) continue;
    await ctx.db
      .update(saleItems)
      .set({ refundedAmount: item.refundedAmount + part })
      .where(eq(saleItems.id, item.id));
    if (item.employeeId && item.commissionRate > 0) {
      await ctx.db.insert(commissions).values({
        salonId: ctx.salonId,
        saleItemId: item.id,
        employeeId: item.employeeId,
        baseAmount: -part,
        rate: item.commissionRate,
        amount: -applyRate(part, item.commissionRate),
      });
    }
  }

  const refunded = sale.refundedAmount + input.amount;
  await ctx.db
    .update(sales)
    .set({ refundedAmount: refunded, status: refunded >= sale.total ? "REFUNDED" : "PARTIALLY_REFUNDED" })
    .where(eq(sales.id, sale.id));

  await audit(ctx, "sale.refund", "sale", sale.id, {
    number: sale.number,
    amount: input.amount,
    method: input.method,
    reason: input.reason,
  });
}

/** Correction : cliente et/ou coiffeur attribué à chaque ligne. Les montants restent inchangés. */
export async function correctSale(ctx: ServiceContext, raw: z.input<typeof correctSaleSchema>) {
  const input = correctSaleSchema.parse(raw);
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Impossible de corriger une vente annulée.");
  const changes: Record<string, unknown>[] = [];

  if (input.customerId !== undefined && input.customerId !== sale.customerId) {
    let customerName: string | null = null;
    if (input.customerId) {
      const [c] = await ctx.db
        .select()
        .from(customers)
        .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId)));
      if (!c) throw new DomainError("Cliente introuvable.");
      customerName = fullName(c);
      await ctx.db
        .update(customers)
        .set({ lastVisitAt: sql`greatest(coalesce(${customers.lastVisitAt}, ${sale.createdAt.toISOString()}::timestamptz), ${sale.createdAt.toISOString()}::timestamptz)` })
        .where(eq(customers.id, c.id));
    }
    await ctx.db.update(sales).set({ customerId: input.customerId, customerName }).where(eq(sales.id, sale.id));
    changes.push({ field: "customer", from: sale.customerName, to: customerName });
  }

  if (input.items?.length) {
    const items = await ctx.db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    for (const change of input.items) {
      const item = items.find((i) => i.id === change.saleItemId);
      if (!item) throw new DomainError("Ligne de vente introuvable.");
      if (item.employeeId === change.employeeId) continue;
      const [employee] = change.employeeId
        ? await ctx.db
            .select()
            .from(employees)
            .where(and(eq(employees.id, change.employeeId), eq(employees.salonId, ctx.salonId)))
        : [null];
      if (change.employeeId && !employee) throw new DomainError("Coiffeur introuvable.");
      const [service] = item.serviceId
        ? await ctx.db.select({ commissionRate: services.commissionRate }).from(services).where(eq(services.id, item.serviceId))
        : [null];
      const rate = resolveCommissionRate(employee ?? null, service?.commissionRate ?? null);
      const net = item.lineTotal - item.refundedAmount;

      await reverseCommissions(ctx, sale.id, [item.id]);
      await ctx.db
        .update(saleItems)
        .set({
          employeeId: employee?.id ?? null,
          employeeName: employee ? fullName(employee) : null,
          commissionRate: rate,
          commissionAmount: computeCommission(item.lineTotal, rate),
        })
        .where(eq(saleItems.id, item.id));
      if (employee && rate > 0 && net > 0) {
        await ctx.db.insert(commissions).values({
          salonId: ctx.salonId,
          saleItemId: item.id,
          employeeId: employee.id,
          baseAmount: net,
          rate,
          amount: computeCommission(net, rate),
        });
      }
      changes.push({ field: "employee", item: item.name, from: item.employeeName, to: employee ? fullName(employee) : null });
    }
  }

  if (input.note !== undefined) {
    await ctx.db.update(sales).set({ note: input.note }).where(eq(sales.id, sale.id));
  }

  await audit(ctx, "sale.correct", "sale", sale.id, { number: sale.number, changes, reason: input.reason });
}
