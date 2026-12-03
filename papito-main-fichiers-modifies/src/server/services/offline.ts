import { toYmd } from "@/lib/domain/dates";
import { and, eq } from "drizzle-orm";
import { can } from "@/lib/domain/permissions";
import type { CreateTicketInput } from "@/lib/validators/queue";
import { offlineOpSchema, type OfflineKind, type OfflineOp } from "@/lib/validators/offline";
import { offlineOps, sales } from "@/server/db/schema";
import { DomainError, type ServiceContext } from "./context";
import { createTicket } from "./queue";
import { createSale, type CreateSaleInput } from "./sales";
import { createExpenseWithStock } from "./stock";

/**
 * Exécute une opération une seule fois pour un identifiant généré sur l'appareil.
 * Si la réponse s'est perdue (coupure) et que l'appareil la renvoie, rien n'est créé en double :
 * l'identifiant du premier résultat est renvoyé. Doit tourner dans une transaction.
 */
export async function runOnce(
  ctx: ServiceContext,
  opId: string,
  kind: OfflineKind,
  fn: () => Promise<{ id: string }>,
): Promise<{ id: string; duplicate: boolean }> {
  const [claimed] = await ctx.db
    .insert(offlineOps)
    .values({ id: opId, salonId: ctx.salonId, kind })
    .onConflictDoNothing()
    .returning({ id: offlineOps.id });
  if (!claimed) {
    const [prev] = await ctx.db
      .select()
      .from(offlineOps)
      .where(and(eq(offlineOps.id, opId), eq(offlineOps.salonId, ctx.salonId)));
    if (!prev?.resultId) throw new DomainError("Opération déjà reçue.");
    return { id: prev.resultId, duplicate: true };
  }
  const result = await fn();
  await ctx.db.update(offlineOps).set({ resultId: result.id }).where(eq(offlineOps.id, opId));
  return { id: result.id, duplicate: false };
}

/** Vente encaissée une seule fois, même si la caisse la renvoie après une coupure. */
export async function createSaleOnce(ctx: ServiceContext, opId: string, input: CreateSaleInput, at?: Date) {
  const r = await runOnce(ctx, opId, "sale", () => createSale(ctx, input, { at }));
  const [sale] = await ctx.db
    .select({ id: sales.id, number: sales.number, total: sales.total, amountDue: sales.amountDue })
    .from(sales)
    .where(eq(sales.id, r.id));
  return { ...sale, duplicate: r.duplicate };
}

/** Heure retenue : celle de l'appareil, sans aller dans le futur ni remonter à plus de 7 jours. */
function effectiveAt(iso: string): Date {
  const t = new Date(iso).getTime();
  const now = Date.now();
  return new Date(Math.min(now, Math.max(t, now - 7 * 24 * 3600 * 1000)));
}

/** Rejoue une opération faite hors ligne, avec les mêmes contrôles qu'en ligne. */
export async function applyOfflineOp(ctx: ServiceContext, raw: OfflineOp) {
  const op = offlineOpSchema.parse(raw);
  const at = effectiveAt(op.createdAt);
  const need = { sale: "pos.use", expense: "expenses.create", ticket: "queue.manage" } as const;
  if (!can(ctx.role, need[op.kind])) throw new DomainError("Action non autorisée pour ce compte.");
  switch (op.kind) {
    case "sale":
      return createSaleOnce(ctx, op.id, op.payload as CreateSaleInput, at);
    case "expense": {
      const p = op.payload as Parameters<typeof createExpenseWithStock>[1] & {
        stock?: Parameters<typeof createExpenseWithStock>[2];
      };
      // Un caissier paie depuis la caisse, sauf une dépense oubliée datée d'un jour passé.
      const input = can(ctx.role, "expenses.view")
        ? p
        : { ...p, paidFromRegister: p.paidFromRegister !== false || p.date >= toYmd(at, ctx.timezone) };
      return runOnce(ctx, op.id, "expense", () => createExpenseWithStock(ctx, input, p.stock ?? null, null, { at }));
    }
    case "ticket":
      return runOnce(ctx, op.id, "ticket", () => createTicket(ctx, op.payload as CreateTicketInput, { at }));
  }
}
