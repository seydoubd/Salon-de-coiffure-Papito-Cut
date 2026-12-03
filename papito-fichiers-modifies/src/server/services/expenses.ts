import { and, eq, gte, isNull, lt, sum } from "drizzle-orm";
import { z } from "zod";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { dayStart, toYmd } from "@/lib/domain/dates";
import { fullName } from "@/lib/format";
import { cashMovements, commissions, employees, expenseCategories, expenses, files } from "@/server/db/schema";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, expenseSchema, payCommissionsSchema } from "@/lib/validators/expenses";
import { audit } from "./audit";
import { getOpenRegisterRow, getRegisterDetail } from "./cash";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";

export type Attachment = { filename: string; mimeType: string; data: Buffer };

export async function storeFile(ctx: ServiceContext, file: Attachment) {
  if (!ATTACHMENT_TYPES.includes(file.mimeType)) {
    throw new DomainError("Format de fichier non accepté (JPG, PNG, WebP ou PDF).");
  }
  if (file.data.byteLength > ATTACHMENT_MAX_BYTES) throw new DomainError("Fichier trop volumineux (3 Mo maximum).");
  const [row] = await ctx.db
    .insert(files)
    .values({
      salonId: ctx.salonId,
      filename: file.filename.slice(0, 200),
      mimeType: file.mimeType,
      size: file.data.byteLength,
      data: file.data,
      createdById: ctx.userId,
    })
    .returning({ id: files.id });
  return row.id;
}

export async function createExpense(
  ctx: ServiceContext,
  raw: z.input<typeof expenseSchema>,
  attachment: Attachment | null = null,
  opts: EffectiveAt = {},
) {
  const input = expenseSchema.parse(raw);
  const [category] = await ctx.db
    .select()
    .from(expenseCategories)
    .where(and(eq(expenseCategories.id, input.categoryId), eq(expenseCategories.salonId, ctx.salonId)));
  if (!category) throw new DomainError("Catégorie introuvable.");
  if (input.date > toYmd(new Date(), ctx.timezone)) {
    throw new DomainError("La date de la dépense ne peut pas être dans le futur.");
  }

  const paidFromRegister = input.paidFromRegister && input.paymentMethod === "CASH";
  let registerId: string | null = null;
  if (paidFromRegister) {
    const register = await getOpenRegisterRow(ctx);
    if (!register) throw new DomainError("La caisse est fermée : impossible de payer depuis la caisse.");
    const detail = await getRegisterDetail(ctx, register.id);
    if (detail && detail.expected < input.amount) {
      throw new DomainError("La caisse ne contient pas assez d'espèces pour cette dépense.");
    }
    registerId = register.id;
  }

  const attachmentId = attachment ? await storeFile(ctx, attachment) : null;
  const at = opts.at ?? new Date();
  const [row] = await ctx.db
    .insert(expenses)
    .values({
      salonId: ctx.salonId,
      categoryId: category.id,
      amount: input.amount,
      date: input.date,
      description: input.description,
      paymentMethod: input.paymentMethod,
      paidFromRegister,
      attachmentId,
      createdById: ctx.userId,
      createdAt: at,
    })
    .returning();

  if (registerId) {
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: registerId,
      type: "EXPENSE",
      amount: -input.amount,
      description: `Dépense : ${category.name}${input.description ? ` — ${input.description}` : ""}`.slice(0, 200),
      expenseId: row.id,
      createdById: ctx.userId,
      createdAt: at,
    });
  }
  await audit(ctx, "expense.create", "expense", row.id, { amount: input.amount, category: category.name }, at);
  return row;
}

/** Suppression logique (la dépense reste consultable dans le journal d'audit). */
export async function deleteExpense(ctx: ServiceContext, expenseId: string, reason: string) {
  const [row] = await ctx.db
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, expenseId), eq(expenses.salonId, ctx.salonId), isNull(expenses.deletedAt)));
  if (!row) throw new DomainError("Dépense introuvable.");

  if (row.paidFromRegister) {
    const [movement] = await ctx.db.select().from(cashMovements).where(eq(cashMovements.expenseId, row.id));
    const register = await getOpenRegisterRow(ctx);
    // Si la caisse d'origine est encore ouverte, les espèces y sont remises.
    if (movement && register && movement.cashRegisterId === register.id) {
      await ctx.db.insert(cashMovements).values({
        salonId: ctx.salonId,
        cashRegisterId: register.id,
        type: "IN",
        amount: row.amount,
        description: "Annulation d'une dépense",
        expenseId: row.id,
        createdById: ctx.userId,
      });
    }
  }
  await ctx.db.update(expenses).set({ deletedAt: new Date(), deletedById: ctx.userId }).where(eq(expenses.id, row.id));
  await audit(ctx, "expense.delete", "expense", row.id, { amount: row.amount, reason });
}

/** Paiement des commissions en attente d'un employé sur une période → dépense « Salaires ». */
export async function payCommissions(ctx: ServiceContext, raw: z.input<typeof payCommissionsSchema>) {
  const input = payCommissionsSchema.parse(raw);
  const start = dayStart(input.from, ctx.timezone);
  const end = new Date(dayStart(input.to, ctx.timezone).getTime() + 24 * 3600 * 1000);
  const [employee] = await ctx.db
    .select()
    .from(employees)
    .where(and(eq(employees.id, input.employeeId), eq(employees.salonId, ctx.salonId)));
  if (!employee) throw new DomainError("Employé introuvable.");

  const where = and(
    eq(commissions.salonId, ctx.salonId),
    eq(commissions.employeeId, employee.id),
    eq(commissions.status, "PENDING"),
    gte(commissions.createdAt, start),
    lt(commissions.createdAt, end),
  );
  const [{ total }] = await ctx.db
    .select({ total: sum(commissions.amount).mapWith(Number) })
    .from(commissions)
    .where(where);
  const amount = total ?? 0;
  if (amount <= 0) throw new DomainError("Aucune commission à payer sur cette période.");

  const [salaries] = await ctx.db
    .select()
    .from(expenseCategories)
    .where(and(eq(expenseCategories.salonId, ctx.salonId), eq(expenseCategories.code, "SALARIES")));
  if (!salaries) throw new DomainError("Catégorie de dépense « Salaires » introuvable.");

  const label = `Commissions ${fullName(employee)} — du ${format(start, "d MMM", { locale: fr })} au ${format(
    dayStart(input.to, ctx.timezone),
    "d MMM yyyy",
    { locale: fr },
  )}`;
  const expense = await createExpense(ctx, {
    categoryId: salaries.id,
    amount,
    date: input.to,
    description: label,
    paymentMethod: input.paymentMethod,
    paidFromRegister: input.paymentMethod === "CASH",
  });
  await ctx.db
    .update(commissions)
    .set({ status: "PAID", paidAt: new Date(), payoutExpenseId: expense.id })
    .where(where);
  await audit(ctx, "commission.payout", "employee", employee.id, { amount, from: input.from, to: input.to });
  return { amount, expenseId: expense.id };
}
