import { and, eq, inArray, sql } from "drizzle-orm";
import { loyaltyConfig, saleEarnsStamp, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { loyaltySettingsSchema, type LoyaltySettingsInput } from "@/lib/validators/loyalty";
import { getLoyaltySettings } from "@/server/queries/loyalty";
import { loyaltyEntries, saleItems, sales, salons } from "@/server/db/schema";
import { audit } from "./audit";
import type { ServiceContext } from "./context";

export function getLoyaltyConfig(ctx: ServiceContext): Promise<LoyaltyConfig> {
  return getLoyaltySettings(ctx.salonId, ctx.db);
}

/** Réglages (propriétaire). La date de lancement est fixée à la première activation et ne bouge plus. */
export async function updateLoyaltySettings(ctx: ServiceContext, raw: LoyaltySettingsInput) {
  const input = loyaltySettingsSchema.parse(raw);
  const current = await getLoyaltyConfig(ctx);
  const loyalty: LoyaltyConfig = loyaltyConfig({
    ...input,
    launchedAt: current.launchedAt ?? (input.enabled ? new Date().toISOString() : null),
  });
  await ctx.db
    .update(salons)
    .set({ settings: sql`${salons.settings} || ${JSON.stringify({ loyalty })}::jsonb` })
    .where(eq(salons.id, ctx.salonId));
  await audit(ctx, "loyalty.settings", "salon", ctx.salonId, {
    enabled: loyalty.enabled,
    stampsForReward: loyalty.stampsForReward,
    rewardCap: loyalty.rewardCap,
  });
  return loyalty;
}

type EntryKind = (typeof loyaltyEntries.$inferInsert)["kind"];

async function addEntry(
  ctx: ServiceContext,
  v: {
    customerId: string;
    delta: number;
    kind: EntryKind;
    occurredAt: Date;
    saleId?: string | null;
    note?: string | null;
  },
) {
  await ctx.db.insert(loyaltyEntries).values({
    salonId: ctx.salonId,
    customerId: v.customerId,
    delta: v.delta,
    kind: v.kind,
    saleId: v.saleId ?? null,
    note: v.note ?? null,
    createdById: ctx.userId,
    occurredAt: v.occurredAt,
  });
}

/**
 * Remet le tampon d'une vente en accord avec son état actuel (idempotent).
 * Appelée après chaque création, annulation, remboursement ou correction :
 * - vente éligible et tampon absent → +1 (si le programme est actif) ;
 * - tampon tenu par un client qui ne devrait plus l'avoir → contrepassation.
 */
export async function syncSaleStamp(ctx: ServiceContext, saleId: string) {
  const [sale] = await ctx.db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.salonId, ctx.salonId)));
  if (!sale) return;
  const config = await getLoyaltyConfig(ctx);
  const items = await ctx.db.select().from(saleItems).where(eq(saleItems.saleId, saleId));
  const eligible = saleEarnsStamp({
    hasCustomer: !!sale.customerId,
    cancelled: sale.status === "CANCELLED",
    at: sale.createdAt,
    launchedAt: config.launchedAt,
    lines: items.map((i) => ({
      grantsStamp: i.grantsStamp,
      byCard: !!i.customerCardId,
      offered: i.offeredValue > 0,
      reward: i.loyaltyDiscount > 0,
      netPaid: i.lineTotal - i.refundedAmount,
    })),
  });
  const target = eligible ? sale.customerId : null;
  const held = await ctx.db
    .select({
      customerId: loyaltyEntries.customerId,
      net: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number),
    })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.saleId, saleId), inArray(loyaltyEntries.kind, ["EARN", "EARN_REVERSAL"])))
    .groupBy(loyaltyEntries.customerId);

  const now = new Date();
  for (const h of held) {
    if (h.net > 0 && h.customerId !== target) {
      await addEntry(ctx, { customerId: h.customerId, delta: -h.net, kind: "EARN_REVERSAL", saleId, occurredAt: now });
    }
  }
  const alreadyHeld = held.some((h) => h.customerId === target && h.net > 0);
  if (target && !alreadyHeld && config.enabled) {
    await addEntry(ctx, { customerId: target, delta: 1, kind: "EARN", saleId, occurredAt: sale.createdAt });
  }
}
