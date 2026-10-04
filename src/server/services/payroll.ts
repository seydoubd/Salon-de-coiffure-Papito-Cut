import { and, eq, gte, isNull, lt, lte, ne, sum } from "drizzle-orm";
import { dayStart } from "@/lib/domain/dates";
import { formatDate, fullName } from "@/lib/format";
import {
  advanceSchema,
  cancelAdvanceSchema,
  payEmployeeSchema,
  type AdvanceInput,
  type PayEmployeeInput,
} from "@/lib/validators/payroll";
import {
  commissions,
  employeeAdvances,
  employeePayouts,
  employees,
  expenseCategories,
  sales,
} from "@/server/db/schema";
import { audit } from "./audit";
import { DomainError, type ServiceContext } from "./context";
import { createExpense, deleteExpense } from "./expenses";

type Reader = Pick<ServiceContext, "db" | "salonId" | "timezone">;

async function getEmployee(ctx: Pick<ServiceContext, "db" | "salonId">, id: string) {
  const [e] = await ctx.db
    .select()
    .from(employees)
    .where(and(eq(employees.id, id), eq(employees.salonId, ctx.salonId), isNull(employees.deletedAt)));
  if (!e) throw new DomainError("Coiffeur introuvable.");
  return e;
}

async function salariesCategory(ctx: ServiceContext) {
  const [c] = await ctx.db
    .select()
    .from(expenseCategories)
    .where(and(eq(expenseCategories.salonId, ctx.salonId), eq(expenseCategories.code, "SALARIES")));
  if (!c) throw new DomainError("Catégorie de dépense « Salaires » introuvable.");
  return c;
}

const periodLabel = (from: string, to: string) =>
  `du ${formatDate(from, "d MMM", "UTC")} au ${formatDate(to, "d MMM yyyy", "UTC")}`;

/** Avance sur paie : sortie d'argent (dépense « Salaires »), déduite de la prochaine paie. */
export async function giveAdvance(ctx: ServiceContext, raw: AdvanceInput) {
  const input = advanceSchema.parse(raw);
  const employee = await getEmployee(ctx, input.employeeId);
  const category = await salariesCategory(ctx);
  const expense = await createExpense(ctx, {
    categoryId: category.id,
    amount: input.amount,
    date: input.date,
    description: `Avance ${fullName(employee)}${input.note ? ` (${input.note})` : ""}`,
    paymentMethod: input.paymentMethod,
    paidFromRegister: input.paymentMethod === "CASH" && input.paidFromRegister,
  });
  const [row] = await ctx.db
    .insert(employeeAdvances)
    .values({
      salonId: ctx.salonId,
      employeeId: employee.id,
      amount: input.amount,
      date: input.date,
      note: input.note,
      paymentMethod: input.paymentMethod,
      expenseId: expense.id,
      createdById: ctx.userId,
    })
    .returning();
  await audit(ctx, "payroll.advance", "employee", employee.id, { amount: input.amount, note: input.note });
  return row;
}

/** Annule une avance pas encore déduite : la dépense est supprimée (et l'argent remis en caisse si besoin). */
export async function cancelAdvance(ctx: ServiceContext, raw: { id: string; reason: string }) {
  const input = cancelAdvanceSchema.parse(raw);
  const [row] = await ctx.db
    .select()
    .from(employeeAdvances)
    .where(and(eq(employeeAdvances.id, input.id), eq(employeeAdvances.salonId, ctx.salonId)));
  if (!row || row.cancelledAt) throw new DomainError("Avance introuvable.");
  if (row.payoutId) throw new DomainError("Cette avance a déjà été déduite d'une paie.");
  if (row.expenseId) await deleteExpense(ctx, row.expenseId, input.reason);
  await ctx.db.update(employeeAdvances).set({ cancelledAt: new Date() }).where(eq(employeeAdvances.id, row.id));
  await audit(ctx, "payroll.advance_cancel", "employee", row.employeeId, { amount: row.amount, reason: input.reason });
}

const openAdvances = (salonId: string, employeeId: string, to: string) =>
  and(
    eq(employeeAdvances.salonId, salonId),
    eq(employeeAdvances.employeeId, employeeId),
    isNull(employeeAdvances.payoutId),
    isNull(employeeAdvances.cancelledAt),
    lte(employeeAdvances.date, to),
  );

const pendingCommissions = (ctx: Reader, employeeId: string, from: string, to: string) =>
  and(
    eq(commissions.salonId, ctx.salonId),
    eq(commissions.employeeId, employeeId),
    eq(commissions.status, "PENDING"),
    gte(commissions.createdAt, dayStart(from, ctx.timezone)),
    lt(commissions.createdAt, new Date(dayStart(to, ctx.timezone).getTime() + 24 * 3600 * 1000)),
  );

/** Bonus des clients pour ce coiffeur, pas encore versés (ventes non annulées de la période). */
const pendingTips = (ctx: Reader, employeeId: string, from: string, to: string) =>
  and(
    eq(sales.salonId, ctx.salonId),
    eq(sales.tipEmployeeId, employeeId),
    isNull(sales.tipPayoutId),
    ne(sales.status, "CANCELLED"),
    gte(sales.createdAt, dayStart(from, ctx.timezone)),
    lt(sales.createdAt, new Date(dayStart(to, ctx.timezone).getTime() + 24 * 3600 * 1000)),
  );

/** Solde d'un coiffeur sur une période : commissions gagnées non payées, bonus des clients, fixe proposé, avances à déduire. */
export async function payrollBalance(ctx: Reader, employeeId: string, from: string, to: string) {
  const employee = await getEmployee(ctx, employeeId);
  const [[c], [t], [a]] = await Promise.all([
    ctx.db
      .select({ total: sum(commissions.amount).mapWith(Number) })
      .from(commissions)
      .where(pendingCommissions(ctx, employeeId, from, to)),
    ctx.db
      .select({ total: sum(sales.tipAmount).mapWith(Number) })
      .from(sales)
      .where(pendingTips(ctx, employeeId, from, to)),
    ctx.db
      .select({ total: sum(employeeAdvances.amount).mapWith(Number) })
      .from(employeeAdvances)
      .where(openAdvances(ctx.salonId, employeeId, to)),
  ]);
  const commissionsAmount = employee.compensationType === "FIXED" ? 0 : (c?.total ?? 0);
  const fixedAmount = employee.compensationType === "COMMISSION" ? 0 : employee.fixedSalary;
  const tipsAmount = t?.total ?? 0;
  const advancesAmount = a?.total ?? 0;
  return {
    commissionsAmount,
    tipsAmount,
    fixedAmount,
    advancesAmount,
    net: commissionsAmount + tipsAmount + fixedAmount - advancesAmount,
  };
}

/**
 * Paie d'une période : commissions + bonus des clients + fixe − avances. Le net est enregistré en dépense « Salaires »
 * (les avances l'ont déjà été). Si les avances dépassent ce qui est dû, le reste est reporté.
 */
export async function payEmployee(ctx: ServiceContext, raw: PayEmployeeInput) {
  const input = payEmployeeSchema.parse(raw);
  const employee = await getEmployee(ctx, input.employeeId);
  const balance = await payrollBalance(ctx, employee.id, input.from, input.to);
  const gross = balance.commissionsAmount + balance.tipsAmount + input.fixedAmount;
  if (gross <= 0 && balance.advancesAmount <= 0) throw new DomainError("Rien à payer sur cette période.");
  const due = gross - balance.advancesAmount;
  const net = Math.max(0, due);
  const carriedOver = Math.max(0, -due);

  const expense =
    net > 0
      ? await createExpense(ctx, {
          categoryId: (await salariesCategory(ctx)).id,
          amount: net,
          date: input.to,
          description: `Paie ${fullName(employee)} ${periodLabel(input.from, input.to)}`,
          paymentMethod: input.paymentMethod,
          paidFromRegister: input.paymentMethod === "CASH" && input.paidFromRegister,
        })
      : null;

  const [payout] = await ctx.db
    .insert(employeePayouts)
    .values({
      salonId: ctx.salonId,
      employeeId: employee.id,
      periodFrom: input.from,
      periodTo: input.to,
      commissionsAmount: balance.commissionsAmount,
      fixedAmount: input.fixedAmount,
      advancesAmount: balance.advancesAmount,
      tipsAmount: balance.tipsAmount,
      netAmount: net,
      carriedOver,
      paymentMethod: input.paymentMethod,
      expenseId: expense?.id ?? null,
      note: input.note,
      createdById: ctx.userId,
    })
    .returning();

  await ctx.db
    .update(commissions)
    .set({ status: "PAID", paidAt: new Date(), payoutId: payout.id, payoutExpenseId: expense?.id ?? null })
    .where(pendingCommissions(ctx, employee.id, input.from, input.to));
  await ctx.db
    .update(sales)
    .set({ tipPayoutId: payout.id })
    .where(pendingTips(ctx, employee.id, input.from, input.to));
  await ctx.db
    .update(employeeAdvances)
    .set({ payoutId: payout.id })
    .where(openAdvances(ctx.salonId, employee.id, input.to));
  if (carriedOver > 0) {
    await ctx.db.insert(employeeAdvances).values({
      salonId: ctx.salonId,
      employeeId: employee.id,
      amount: carriedOver,
      date: input.to,
      note: "Reste d'avance reporté",
      paymentMethod: input.paymentMethod,
      createdById: ctx.userId,
    });
  }
  await audit(ctx, "payroll.payout", "employee", employee.id, {
    amount: net,
    commissions: balance.commissionsAmount,
    ...(balance.tipsAmount ? { tips: balance.tipsAmount } : {}),
    fixed: input.fixedAmount,
    advances: balance.advancesAmount,
    from: input.from,
    to: input.to,
  });
  return payout;
}
