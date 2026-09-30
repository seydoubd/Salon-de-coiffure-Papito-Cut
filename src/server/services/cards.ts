import { and, eq, inArray, isNull } from "drizzle-orm";
import type { z } from "zod";
import { cardPlanSchema } from "@/lib/validators/cards";
import { cardPlans, services } from "@/server/db/schema";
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
