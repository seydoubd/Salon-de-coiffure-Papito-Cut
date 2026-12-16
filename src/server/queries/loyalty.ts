import { and, eq, sql } from "drizzle-orm";
import { loyaltyConfig, loyaltyProgress, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { db, type Executor } from "@/server/db";
import { loyaltyEntries, salons } from "@/server/db/schema";

/** Solde de tampons d'un client (somme du carnet). */
export async function loyaltyBalance(x: Executor, salonId: string, customerId: string): Promise<number> {
  const [row] = await x
    .select({ total: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number) })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.salonId, salonId), eq(loyaltyEntries.customerId, customerId)));
  return row?.total ?? 0;
}

export async function getLoyaltySettings(salonId: string, x: Executor = db): Promise<LoyaltyConfig> {
  const [row] = await x.select({ settings: salons.settings }).from(salons).where(eq(salons.id, salonId));
  return loyaltyConfig(row?.settings.loyalty);
}

/** Ce que la caisse doit savoir du client sélectionné. */
export async function getPosLoyalty(salonId: string, customerId: string) {
  const config = await getLoyaltySettings(salonId);
  const progress = loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward);
  return {
    enabled: config.enabled,
    stampsForReward: config.stampsForReward,
    rewardCap: config.rewardCap,
    ...progress,
  };
}
