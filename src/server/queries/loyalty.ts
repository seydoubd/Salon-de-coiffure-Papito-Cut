import { and, asc, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Role } from "@/lib/domain/constants";
import { loyaltyConfig, loyaltyProgress, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { can } from "@/lib/domain/permissions";
import { REFERRAL_CODE_RE } from "@/lib/domain/referral";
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

/** « Déjà venu » : une vente payée (rien à payer) non annulée, quelle qu'en soit la date ou le contenu. */
export async function hasPaidSale(x: Executor, salonId: string, customerId: string): Promise<boolean> {
  const [paid] = await x
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.salonId, salonId),
        eq(sales.customerId, customerId),
        ne(sales.status, "CANCELLED"),
        eq(sales.amountDue, 0),
      ),
    )
    .limit(1);
  return !!paid;
}

/** Nombre de filleuls dont le parrainage est actuellement donné à ce parrain. */
export async function referralCount(x: Executor, salonId: string, parrainId: string): Promise<number> {
  const rows = await x
    .select({ filleulId: loyaltyEntries.referralCustomerId })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, parrainId),
        eq(loyaltyEntries.referralSide, "PARRAIN"),
      ),
    )
    .groupBy(loyaltyEntries.referralCustomerId)
    .having(sql`sum(${loyaltyEntries.delta}) > 0`);
  return rows.length;
}

/** Le filleul a-t-il actuellement son tampon de bienvenue ? */
export async function referralGranted(x: Executor, salonId: string, filleulId: string): Promise<boolean> {
  const [row] = await x
    .select({ net: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number) })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, filleulId),
        eq(loyaltyEntries.referralSide, "FILLEUL"),
      ),
    );
  return (row?.net ?? 0) > 0;
}

/** Page d'inscription : prénom du parrain d'un code valide (jamais son nom ni son numéro). */
export async function getReferrerFirstName(salonId: string, code: string): Promise<string | null> {
  if (!REFERRAL_CODE_RE.test(code)) return null;
  const [p] = await db
    .select({ firstName: customers.firstName })
    .from(customers)
    .where(and(eq(customers.salonId, salonId), eq(customers.referralCode, code), isNull(customers.deletedAt)))
    .limit(1);
  return p?.firstName ?? null;
}

/** Ce que la caisse doit savoir du client sélectionné. */
export async function getPosLoyalty(salonId: string, customerId: string, role: Role) {
  const config = await getLoyaltySettings(salonId);
  const progress = loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward);
  const [c] = await db
    .select({ referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  let referralPending = false;
  let canSetReferrer = false;
  if (c && config.enabled && config.referralEnabled) {
    if (c.referredById) {
      const [p] = await db
        .select({ deletedAt: customers.deletedAt })
        .from(customers)
        .where(and(eq(customers.id, c.referredById), eq(customers.salonId, salonId)));
      const granted = await referralGranted(db, salonId, customerId);
      referralPending = !granted && !!p && !p.deletedAt;
    } else canSetReferrer = can(role, "customers.manage") && !(await hasPaidSale(db, salonId, customerId));
  }
  return {
    enabled: config.enabled,
    stampsForReward: config.stampsForReward,
    rewardCap: config.rewardCap,
    ...progress,
    /** Filleul dont le parrainage n'est pas encore donné : « 1re visite : +1 tampon parrainage ». */
    referralPending,
    /** « Parrainé par ? » : client sans parrain et jamais venu. */
    canSetReferrer,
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

/** Bloc Fidélité de la fiche client : solde, lien, 50 derniers mouvements, parrainage. */
export async function getCustomerLoyalty(salonId: string, customerId: string) {
  const config = await getLoyaltySettings(salonId);
  const [c] = await db
    .select({
      token: customers.loyaltyToken,
      referralCode: customers.referralCode,
      referredById: customers.referredById,
    })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  if (!c) return null;
  const other = alias(customers, "other");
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
      referralSide: loyaltyEntries.referralSide,
      otherFirstName: other.firstName,
    })
    .from(loyaltyEntries)
    .leftJoin(sales, eq(sales.id, loyaltyEntries.saleId))
    .leftJoin(users, eq(users.id, loyaltyEntries.createdById))
    .leftJoin(other, eq(other.id, loyaltyEntries.referralCustomerId))
    .where(and(eq(loyaltyEntries.salonId, salonId), eq(loyaltyEntries.customerId, customerId)))
    .orderBy(desc(loyaltyEntries.occurredAt), desc(loyaltyEntries.createdAt))
    .limit(50);

  const [referrer] = c.referredById
    ? await db
        .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName })
        .from(customers)
        .where(and(eq(customers.id, c.referredById), eq(customers.salonId, salonId)))
    : [];
  const filleuls = await db
    .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName })
    .from(customers)
    .where(and(eq(customers.salonId, salonId), eq(customers.referredById, customerId), isNull(customers.deletedAt)))
    .orderBy(desc(customers.createdAt))
    .limit(100);
  // Date de venue = date de la vente qualifiante, pour les parrainages actuellement donnés.
  const granted = await db
    .select({
      filleulId: loyaltyEntries.referralCustomerId,
      at: sql`max(${loyaltyEntries.occurredAt}) filter (where ${loyaltyEntries.kind} = 'REFERRAL')`.mapWith(
        (v: string | Date | null) => (v ? new Date(v) : null),
      ),
    })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, customerId),
        eq(loyaltyEntries.referralSide, "PARRAIN"),
      ),
    )
    .groupBy(loyaltyEntries.referralCustomerId)
    .having(sql`sum(${loyaltyEntries.delta}) > 0`);
  const cameAt = new Map(granted.map((g) => [g.filleulId, g.at]));

  return {
    config,
    token: c.token,
    progress: loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward),
    entries,
    referral: {
      salonId,
      code: c.referralCode,
      referrer: referrer ?? null,
      /** Le client est déjà venu : changer son parrain est réservé au propriétaire ou au gérant. */
      qualified: await hasPaidSale(db, salonId, customerId),
      filleuls: filleuls.map((x) => ({ ...x, cameAt: cameAt.get(x.id) ?? null })),
    },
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
      referralCode: customers.referralCode,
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
    /** Parrainage : code du lien et nombre d'amis venus. Jamais de nom ni de numéro de filleul. */
    referral:
      config.enabled && config.referralEnabled
        ? { salonId: row.salonId, code: row.referralCode, count: await referralCount(db, row.salonId, row.id) }
        : null,
  };
}
