import { eq, sql } from "drizzle-orm";
import { loyaltyConfig, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { loyaltySettingsSchema, type LoyaltySettingsInput } from "@/lib/validators/loyalty";
import { getLoyaltySettings } from "@/server/queries/loyalty";
import { salons } from "@/server/db/schema";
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
