import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { loyaltyConfig, loyaltyProgress, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { db, type Executor } from "@/server/db";
import { customers, loyaltyEntries, sales, salons, users } from "@/server/db/schema";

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

/**
 * Vente qualifiante du parrainage : la plus ancienne vente du client dont le tampon est actuellement acquis
 * (EARN − EARN_REVERSAL > 0). Une vente annulée, remboursée ou réattribuée n'en est plus une.
 */
export async function qualifyingSale(
  x: Executor,
  salonId: string,
  customerId: string,
  /** Les ventes antérieures à cette date ne comptent pas (mise en route du parrainage). */
  since?: Date | null,
): Promise<{ id: string; createdAt: Date } | null> {
  const [row] = await x
    .select({ id: sales.id, createdAt: sales.createdAt })
    .from(loyaltyEntries)
    .innerJoin(sales, eq(sales.id, loyaltyEntries.saleId))
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, customerId),
        inArray(loyaltyEntries.kind, ["EARN", "EARN_REVERSAL"]),
        since ? gte(sales.createdAt, since) : undefined,
      ),
    )
    .groupBy(sales.id, sales.createdAt)
    .having(sql`sum(${loyaltyEntries.delta}) > 0`)
    .orderBy(asc(sales.createdAt), asc(sales.id))
    .limit(1);
  return row ?? null;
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

/** Carte de fidélité du client d'une vente, pour le reçu (null si pas de client ou programme inactif). */
export async function getReceiptLoyalty(salonId: string, customerId: string | null) {
  if (!customerId) return null;
  const config = await getLoyaltySettings(salonId);
  if (!config.enabled) return null;
  const [c] = await db
    .select({ token: customers.loyaltyToken })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId), isNull(customers.deletedAt)));
  if (!c) return null;
  const p = loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward);
  return { stamps: p.stamps, target: config.stampsForReward, rewards: p.rewards, token: c.token };
}

/** Bloc Fidélité de la fiche client : solde, lien, 50 derniers mouvements. */
export async function getCustomerLoyalty(salonId: string, customerId: string) {
  const config = await getLoyaltySettings(salonId);
  const [c] = await db
    .select({ token: customers.loyaltyToken })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  if (!c) return null;
  const entries = await db
    .select({
      id: loyaltyEntries.id,
      kind: loyaltyEntries.kind,
      delta: loyaltyEntries.delta,
      note: loyaltyEntries.note,
      occurredAt: loyaltyEntries.occurredAt,
      saleId: loyaltyEntries.saleId,
      saleNumber: sales.number,
      userName: users.fullName,
    })
    .from(loyaltyEntries)
    .leftJoin(sales, eq(sales.id, loyaltyEntries.saleId))
    .leftJoin(users, eq(users.id, loyaltyEntries.createdById))
    .where(and(eq(loyaltyEntries.salonId, salonId), eq(loyaltyEntries.customerId, customerId)))
    .orderBy(desc(loyaltyEntries.occurredAt), desc(loyaltyEntries.createdAt))
    .limit(50);
  return {
    config,
    token: c.token,
    progress: loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward),
    entries,
  };
}
export type CustomerLoyalty = NonNullable<Awaited<ReturnType<typeof getCustomerLoyalty>>>;

/**
 * Carte vue par le client via son lien : prénom, tampons, dernières visites.
 * Jamais de montant, de téléphone ni de nom de famille.
 */
export async function getPublicLoyaltyCard(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  const [row] = await db
    .select({
      id: customers.id,
      firstName: customers.firstName,
      salonId: salons.id,
      salonName: salons.name,
      salonAddress: salons.address,
      timezone: salons.timezone,
    })
    .from(customers)
    .innerJoin(salons, eq(salons.id, customers.salonId))
    .where(and(eq(customers.loyaltyToken, token), isNull(customers.deletedAt)));
  if (!row) return null;
  const config = await getLoyaltySettings(row.salonId);
  // Une visite compte si son tampon n'a pas été retiré (vente annulée, remboursée ou corrigée).
  const visits = await db
    .select({ at: loyaltyEntries.occurredAt })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.customerId, row.id),
        eq(loyaltyEntries.kind, "EARN"),
        sql`(select coalesce(sum(r.delta), 0) from loyalty_entries r where r.sale_id = ${loyaltyEntries.saleId} and r.customer_id = ${loyaltyEntries.customerId} and r.kind in ('EARN', 'EARN_REVERSAL')) > 0`,
      ),
    )
    .orderBy(desc(loyaltyEntries.occurredAt))
    .limit(5);
  return {
    firstName: row.firstName,
    salon: { name: row.salonName, address: row.salonAddress, timezone: row.timezone },
    enabled: config.enabled,
    stampsForReward: config.stampsForReward,
    progress: loyaltyProgress(await loyaltyBalance(db, row.salonId, row.id), config.stampsForReward),
    visits: visits.map((v) => v.at),
  };
}
