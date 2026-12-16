import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { cashMovements, expenseCategories, expenses, files } from "@/server/db/schema";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { formatNumber } from "@/lib/format";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, expenseSchema } from "@/lib/validators/expenses";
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
      throw new DomainError(
        `Le tiroir ne contient que ${formatNumber(detail.expected)} FCFA.` +
          (can(ctx.role, "expenses.view")
            ? " Pour payer avec l'argent gardé des jours précédents, choisissez « Réserve (jours précédents) »."
            : " Demandez au gérant d'enregistrer cette dépense."),
      );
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
