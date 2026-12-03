"use server";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { ATTACHMENT_MAX_BYTES } from "@/lib/validators/expenses";
import { DomainError } from "@/server/services/context";
import { createExpense, deleteExpense } from "@/server/services/expenses";
import { runAction } from "./run";

/** Reçoit un FormData pour permettre l'envoi du justificatif. */
export async function createExpenseAction(form: FormData) {
  return runAction("expenses.create", async (ctx) => {
    const file = form.get("attachment");
    let attachment = null;
    if (file instanceof File && file.size > 0) {
      if (file.size > ATTACHMENT_MAX_BYTES) throw new DomainError("Fichier trop volumineux (3 Mo maximum).");
      attachment = { filename: file.name, mimeType: file.type, data: Buffer.from(await file.arrayBuffer()) };
    }
    const row = await createExpense(
      ctx,
      {
        categoryId: String(form.get("categoryId") ?? ""),
        amount: Number(form.get("amount")),
        date: String(form.get("date") ?? ""),
        description: (form.get("description") as string) || null,
        paymentMethod: String(form.get("paymentMethod")) as "CASH",
        // Une caissière paie les dépenses du jour depuis la caisse ; une dépense oubliée (date passée)
        // est enregistrée à sa date sans toucher à la caisse ouverte.
        paidFromRegister: can(ctx.role, "expenses.view")
          ? form.get("paidFromRegister") === "true"
          : String(form.get("date") ?? "") >= toYmd(new Date(), ctx.timezone),
      },
      attachment,
    );
    return { id: row.id };
  });
}

export async function deleteExpenseAction(id: string, reason: string) {
  return runAction("expenses.delete", async (ctx) => {
    await deleteExpense(ctx, id, reason);
    return null;
  });
}
