import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { computeExpectedCash, computeVariance, isVarianceNoteRequired } from "@/lib/domain/cash";
import { cashMovements, cashRegisters, salons, users } from "@/server/db/schema";
import { audit } from "./audit";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";
import { cashMovementSchema, closeRegisterSchema, openRegisterSchema } from "@/lib/validators/cash";

export async function getOpenRegisterRow(ctx: Pick<ServiceContext, "db" | "salonId">) {
  const [row] = await ctx.db
    .select()
    .from(cashRegisters)
    .where(and(eq(cashRegisters.salonId, ctx.salonId), eq(cashRegisters.status, "OPEN")))
    .limit(1);
  return row ?? null;
}

export async function getRegisterDetail(ctx: Pick<ServiceContext, "db" | "salonId">, registerId: string) {
  const [register] = await ctx.db
    .select({
      register: cashRegisters,
      openedByName: users.fullName,
    })
    .from(cashRegisters)
    .innerJoin(users, eq(users.id, cashRegisters.openedById))
    .where(and(eq(cashRegisters.id, registerId), eq(cashRegisters.salonId, ctx.salonId)));
  if (!register) return null;
  const movements = await ctx.db
    .select({
      id: cashMovements.id,
      type: cashMovements.type,
      amount: cashMovements.amount,
      description: cashMovements.description,
      saleId: cashMovements.saleId,
      createdAt: cashMovements.createdAt,
      userName: users.fullName,
    })
    .from(cashMovements)
    .leftJoin(users, eq(users.id, cashMovements.createdById))
    .where(eq(cashMovements.cashRegisterId, registerId))
    .orderBy(asc(cashMovements.createdAt));
  const expected = computeExpectedCash(register.register.openingFloat, movements);
  const byType = movements.reduce<Record<string, number>>((acc, m) => {
    acc[m.type] = (acc[m.type] ?? 0) + m.amount;
    return acc;
  }, {});
  const closedByName = register.register.closedById
    ? ((await ctx.db.select({ name: users.fullName }).from(users).where(eq(users.id, register.register.closedById)))[0]
        ?.name ?? null)
    : null;
  return { ...register.register, openedByName: register.openedByName, closedByName, movements, expected, byType };
}

export async function openRegister(
  ctx: ServiceContext,
  raw: z.input<typeof openRegisterSchema>,
  opts: EffectiveAt = {},
) {
  const input = openRegisterSchema.parse(raw);
  const existing = await getOpenRegisterRow(ctx);
  if (existing) throw new DomainError("La caisse est déjà ouverte.");
  const at = opts.at ?? new Date();
  const [row] = await ctx.db
    .insert(cashRegisters)
    .values({
      salonId: ctx.salonId,
      openingFloat: input.openingFloat,
      openedById: ctx.userId,
      openedAt: at,
      createdAt: at,
    })
    .returning();
  await audit(ctx, "cash.open", "cash_register", row.id, { openingFloat: input.openingFloat }, at);
  return row;
}

/** Fond de caisse suggéré à l'ouverture : montant compté à la dernière fermeture, sinon 0. */
export async function getSuggestedOpeningFloat(ctx: Pick<ServiceContext, "db" | "salonId">) {
  const [last] = await ctx.db
    .select({ counted: cashRegisters.countedAmount })
    .from(cashRegisters)
    .where(and(eq(cashRegisters.salonId, ctx.salonId), eq(cashRegisters.status, "CLOSED")))
    .orderBy(desc(cashRegisters.closedAt))
    .limit(1);
  return last?.counted ?? 0;
}

/** Correction du fond de caisse de la session ouverte (gérant ou propriétaire), tracée dans le journal d'audit. */
export async function correctOpeningFloat(ctx: ServiceContext, raw: z.input<typeof openRegisterSchema>) {
  const input = openRegisterSchema.parse(raw);
  const register = await getOpenRegisterRow(ctx);
  if (!register) throw new DomainError("La caisse est fermée.");
  if (register.openingFloat === input.openingFloat) return register;
  const [row] = await ctx.db
    .update(cashRegisters)
    .set({ openingFloat: input.openingFloat })
    .where(eq(cashRegisters.id, register.id))
    .returning();
  await audit(ctx, "cash.float.correct", "cash_register", register.id, {
    before: register.openingFloat,
    after: input.openingFloat,
  });
  return row;
}

export async function addCashMovement(ctx: ServiceContext, raw: z.input<typeof cashMovementSchema>) {
  const input = cashMovementSchema.parse(raw);
  const register = await getOpenRegisterRow(ctx);
  if (!register) throw new DomainError("La caisse est fermée.");
  const amount = input.type === "IN" ? input.amount : -input.amount;
  if (amount < 0) {
    const detail = await getRegisterDetail(ctx, register.id);
    if (detail && detail.expected + amount < 0) {
      throw new DomainError("Sortie impossible : la caisse ne contient pas assez d'espèces.");
    }
  }
  const [row] = await ctx.db
    .insert(cashMovements)
    .values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: input.type,
      amount,
      description: input.description,
      createdById: ctx.userId,
    })
    .returning();
  await audit(ctx, "cash.movement", "cash_register", register.id, {
    type: input.type,
    amount,
    description: input.description,
  });
  return row;
}

export async function closeRegister(
  ctx: ServiceContext,
  raw: z.input<typeof closeRegisterSchema>,
  opts: EffectiveAt = {},
) {
  const input = closeRegisterSchema.parse(raw);
  const register = await getOpenRegisterRow(ctx);
  if (!register) throw new DomainError("Aucune caisse ouverte.");
  // Verrou pour éviter une vente concurrente pendant la fermeture.
  await ctx.db.execute(sql`select id from cash_registers where id = ${register.id} for update`);
  const detail = (await getRegisterDetail(ctx, register.id))!;
  const variance = computeVariance(detail.expected, input.countedAmount);
  const [salon] = await ctx.db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, ctx.salonId));
  if (isVarianceNoteRequired(variance, ctx.role, salon.settings.varianceNoteRequiredFor) && !input.note) {
    throw new DomainError("Un écart de caisse doit être justifié.");
  }
  const at = opts.at ?? new Date();
  const [row] = await ctx.db
    .update(cashRegisters)
    .set({
      status: "CLOSED",
      closedAt: at,
      closedById: ctx.userId,
      expectedAmount: detail.expected,
      countedAmount: input.countedAmount,
      variance,
      closingNote: input.note,
    })
    .where(eq(cashRegisters.id, register.id))
    .returning();
  await audit(
    ctx,
    "cash.close",
    "cash_register",
    register.id,
    { expected: detail.expected, counted: input.countedAmount, variance },
    at,
  );
  return row;
}

export async function listRegisters(ctx: Pick<ServiceContext, "db" | "salonId">, limit = 30, offset = 0) {
  return ctx.db
    .select({
      id: cashRegisters.id,
      status: cashRegisters.status,
      openedAt: cashRegisters.openedAt,
      closedAt: cashRegisters.closedAt,
      openingFloat: cashRegisters.openingFloat,
      expectedAmount: cashRegisters.expectedAmount,
      countedAmount: cashRegisters.countedAmount,
      variance: cashRegisters.variance,
      closingNote: cashRegisters.closingNote,
      openedByName: users.fullName,
    })
    .from(cashRegisters)
    .innerJoin(users, eq(users.id, cashRegisters.openedById))
    .where(eq(cashRegisters.salonId, ctx.salonId))
    .orderBy(desc(cashRegisters.openedAt))
    .limit(limit)
    .offset(offset);
}
