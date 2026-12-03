"use server";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { ATTACHMENT_MAX_BYTES } from "@/lib/validators/expenses";
import { DomainError } from "@/server/services/context";
import { createExpenseWithStock, deleteExpenseWithStock } from "@/server/services/stock";
import { runAction } from "./run";

/** Reçoit un FormData pour permettre l'envoi du justificatif. */
export async function createExpenseAction(form: FormData) {
  return runAction(
    "expenses.create",
    async (ctx) => {
      const file = form.get("attachment");
      let attachment = null;
      if (file instanceof File && file.size > 0) {
        if (file.size > ATTACHMENT_MAX_BYTES) throw new DomainError("Fichier trop volumineux (3 Mo maximum).");
        attachment = { filename: file.name, mimeType: file.type, data: Buffer.from(await file.arrayBuffer()) };
      }
      const stockProductId = form.get("stockProductId");
      const row = await createExpenseWithStock(
        ctx,
        {
          categoryId: String(form.get("categoryId") ?? ""),
          amount: Number(form.get("amount")),
          date: String(form.get("date") ?? ""),
          description: (form.get("description") as string) || null,
          paymentMethod: String(form.get("paymentMethod")) as "CASH",
          // Un caissier paie les dépenses du jour depuis la caisse ; une dépense oubliée (date passée)
          // est enregistrée à sa date sans toucher au tiroir.
          paidFromRegister: can(ctx.role, "expenses.view")
            ? form.get("paidFromRegister") === "true"
            : String(form.get("date") ?? "") >= toYmd(new Date(), ctx.timezone),
        },
        stockProductId ? { productId: String(stockProductId), quantity: Number(form.get("stockQuantity")) } : null,
        attachment,
      );
      return { id: row.id };
    },
    { revalidate: ["/depenses", "/stock", "/caisse", "/"] },
  );
}

export async function deleteExpenseAction(id: string, reason: string) {
  return runAction(
    "expenses.delete",
    async (ctx) => {
      await deleteExpenseWithStock(ctx, id, reason);
      return null;
    },
    { revalidate: ["/depenses", "/stock", "/caisse", "/"] },
  );
}
