import { and, eq, inArray, isNull } from "drizzle-orm";
import type { z } from "zod";
import { adjustCardSessionsSchema, cardPlanSchema } from "@/lib/validators/cards";
import { cardAdjustments, cardPlans, customerCards, services } from "@/server/db/schema";
import { audit } from "./audit";
import { DomainError, type ServiceContext } from "./context";

/** Crée ou modifie une formule de carte. Les cartes déjà vendues gardent leurs conditions. */
export async function saveCardPlan(ctx: ServiceContext, raw: z.input<typeof cardPlanSchema>, id?: string) {
  const input = cardPlanSchema.parse(raw);
  const serviceIds = [...new Set(input.serviceIds)];
  if (serviceIds.length) {
    const found = await ctx.db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.salonId, ctx.salonId), inArray(services.id, serviceIds)));
    if (found.length !== serviceIds.length) throw new DomainError("Une prestation sélectionnée est introuvable.");
  }
  const values = { ...input, serviceIds };
  if (id) {
    const [row] = await ctx.db
      .update(cardPlans)
      .set(values)
      .where(and(eq(cardPlans.id, id), eq(cardPlans.salonId, ctx.salonId), isNull(cardPlans.deletedAt)))
      .returning();
    if (!row) throw new DomainError("Forfait prépayé introuvable.");
    await audit(ctx, "card_plan.update", "card_plan", row.id, {
      name: row.name,
      price: row.price,
      sessions: row.sessions,
    });
    return row;
  }
  const [row] = await ctx.db
    .insert(cardPlans)
    .values({ ...values, salonId: ctx.salonId })
    .returning();
  await audit(ctx, "card_plan.create", "card_plan", row.id, {
    name: row.name,
    price: row.price,
    sessions: row.sessions,
  });
  return row;
}

/** Retire une formule de la vente ; les cartes déjà vendues restent utilisables. */
export async function archiveCardPlan(ctx: ServiceContext, id: string) {
  const [row] = await ctx.db
    .update(cardPlans)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(eq(cardPlans.id, id), eq(cardPlans.salonId, ctx.salonId), isNull(cardPlans.deletedAt)))
    .returning();
  if (!row) throw new DomainError("Forfait prépayé introuvable.");
  await audit(ctx, "card_plan.archive", "card_plan", row.id, { name: row.name });
}

/**
 * Corrige à la main le nombre de séances restantes d'une carte (oubli de décompte,
 * geste commercial…). Tracé dans l'historique de la carte et le journal d'activité.
 */
export async function adjustCardSessions(ctx: ServiceContext, raw: z.input<typeof adjustCardSessionsSchema>) {
  const input = adjustCardSessionsSchema.parse(raw);
  const [card] = await ctx.db
    .select()
    .from(customerCards)
    .where(and(eq(customerCards.id, input.cardId), eq(customerCards.salonId, ctx.salonId)))
    .for("update");
  if (!card) throw new DomainError("Forfait prépayé introuvable.");
  if (card.status === "CANCELLED") throw new DomainError("Ce forfait a été annulé.");
  if (input.remainingSessions > card.totalSessions) {
    throw new DomainError(`Ce forfait compte ${card.totalSessions} séances au total.`);
  }
  if (input.remainingSessions === card.remainingSessions) {
    throw new DomainError("Le nombre de séances est inchangé.");
  }
  await ctx.db
    .update(customerCards)
    .set({ remainingSessions: input.remainingSessions })
    .where(eq(customerCards.id, card.id));
  await ctx.db.insert(cardAdjustments).values({
    salonId: ctx.salonId,
    cardId: card.id,
    previousSessions: card.remainingSessions,
    newSessions: input.remainingSessions,
    reason: input.reason,
    createdById: ctx.userId,
  });
  await audit(ctx, "card.adjust", "customer_card", card.id, {
    name: card.name,
    from: card.remainingSessions,
    to: input.remainingSessions,
    reason: input.reason,
  });
}
