import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { loyaltyConfig, phoneKey, saleEarnsStamp, type LoyaltyConfig } from "@/lib/domain/loyalty";
import type { z } from "zod";
import {
  adjustLoyaltySchema,
  joinLoyaltySchema,
  loyaltySettingsSchema,
  type LoyaltySettingsInput,
} from "@/lib/validators/loyalty";
import { formatPhone } from "@/lib/format";
import type { Executor } from "@/server/db";
import { getLoyaltySettings, loyaltyBalance } from "@/server/queries/loyalty";
import { customers, loyaltyEntries, loyaltySignups, saleItems, sales, salons } from "@/server/db/schema";
import { audit } from "./audit";
import { addEntry } from "./loyalty-ledger";
import { syncReferral } from "./referral";
import { DomainError, type ServiceContext } from "./context";

export function getLoyaltyConfig(ctx: ServiceContext): Promise<LoyaltyConfig> {
  return getLoyaltySettings(ctx.salonId, ctx.db);
}

/** Réglages (propriétaire). La date de lancement est fixée à la première activation et ne bouge plus. */
export async function updateLoyaltySettings(ctx: ServiceContext, raw: LoyaltySettingsInput) {
  const input = loyaltySettingsSchema.parse(raw);
  const current = await getLoyaltyConfig(ctx);
  const now = new Date().toISOString();
  const launchedAt = current.launchedAt ?? (input.enabled ? now : null);
  // Date de mise en route du parrainage : à chaque passage de « désactivé » à « activé », et au premier lancement.
  const turnsOn =
    input.referralEnabled && (!current.referralEnabled || (current.launchedAt === null && launchedAt !== null));
  const loyalty: LoyaltyConfig = loyaltyConfig({
    ...input,
    launchedAt,
    referralEnabledAt: turnsOn ? now : current.referralEnabledAt,
  });
  await ctx.db
    .update(salons)
    .set({ settings: sql`${salons.settings} || ${JSON.stringify({ loyalty })}::jsonb` })
    .where(eq(salons.id, ctx.salonId));
  await audit(ctx, "loyalty.settings", "salon", ctx.salonId, {
    enabled: loyalty.enabled,
    stampsForReward: loyalty.stampsForReward,
    rewardCap: loyalty.rewardCap,
    referralEnabled: loyalty.referralEnabled,
  });
  return loyalty;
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
    unpaid: sale.amountDue > 0,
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
  // Programme désactivé : pas de nouveau tampon, mais celui déjà donné par la vente suit son client.
  const movesExisting = held.some((h) => h.net > 0);
  if (target && !alreadyHeld && (config.enabled || movesExisting)) {
    await addEntry(ctx, { customerId: target, delta: 1, kind: "EARN", saleId, occurredAt: sale.createdAt });
  }

  // Parrainage : la vente qualifiante du client actuel, ou de l'ancien client d'une correction, a pu changer.
  // Ordre stable des verrous : pas d'interblocage entre deux corrections croisées.
  const touched = new Set(held.map((h) => h.customerId));
  if (sale.customerId) touched.add(sale.customerId);
  for (const customerId of [...touched].sort()) await syncReferral(ctx, customerId);
}

/** Utilise une coupe offerte. Le client est verrouillé : deux caisses ne peuvent pas dépenser les mêmes tampons. */
export async function redeemReward(
  ctx: ServiceContext,
  v: { customerId: string; saleId: string; at: Date; stampsForReward: number },
) {
  await ctx.db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, v.customerId), eq(customers.salonId, ctx.salonId)))
    .for("update");
  const balance = await loyaltyBalance(ctx.db, ctx.salonId, v.customerId);
  if (balance < v.stampsForReward) throw new DomainError("Ce client n'a pas encore de coupe offerte.");
  await addEntry(ctx, {
    customerId: v.customerId,
    delta: -v.stampsForReward,
    kind: "REDEEM",
    saleId: v.saleId,
    occurredAt: v.at,
  });
}

/** Annulation d'une vente qui portait la coupe offerte : la récompense est rendue (une seule fois). */
export async function reverseSaleReward(ctx: ServiceContext, saleId: string) {
  const rows = await ctx.db
    .select()
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.saleId, saleId), inArray(loyaltyEntries.kind, ["REDEEM", "REDEEM_REVERSAL"])));
  const redeem = rows.find((r) => r.kind === "REDEEM");
  if (!redeem || rows.some((r) => r.kind === "REDEEM_REVERSAL")) return;
  await addEntry(ctx, {
    customerId: redeem.customerId,
    delta: -redeem.delta,
    kind: "REDEEM_REVERSAL",
    saleId,
    occurredAt: new Date(),
  });
}

/** La vente a-t-elle utilisé une coupe offerte ? */
export async function saleHasReward(ctx: ServiceContext, saleId: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.saleId, saleId), eq(loyaltyEntries.kind, "REDEEM")))
    .limit(1);
  return !!row;
}

/** Ajustement manuel (propriétaire ou gérant), motif obligatoire, tracé dans le journal. */
export async function adjustLoyalty(ctx: ServiceContext, raw: z.input<typeof adjustLoyaltySchema>) {
  const input = adjustLoyaltySchema.parse(raw);
  const [c] = await ctx.db
    .select({ id: customers.id, firstName: customers.firstName })
    .from(customers)
    .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId)));
  if (!c) throw new DomainError("Client introuvable.");
  await addEntry(ctx, {
    customerId: c.id,
    delta: input.delta,
    kind: "ADJUST",
    note: input.note,
    occurredAt: new Date(),
  });
  await audit(ctx, "loyalty.adjust", "customer", c.id, { customer: c.firstName, delta: input.delta, note: input.note });
}

/** Nouveau lien de carte : l'ancien cesse de fonctionner. */
export async function regenerateLoyaltyToken(ctx: ServiceContext, customerId: string): Promise<string> {
  const [row] = await ctx.db
    .update(customers)
    .set({ loyaltyToken: sql`replace(gen_random_uuid()::text, '-', '')` })
    .where(and(eq(customers.id, customerId), eq(customers.salonId, ctx.salonId)))
    .returning({ token: customers.loyaltyToken, firstName: customers.firstName });
  if (!row) throw new DomainError("Client introuvable.");
  await audit(ctx, "loyalty.link", "customer", customerId, { customer: row.firstName });
  return row.token;
}

/** Par appareil : 5 inscriptions par tranche de 10 minutes. */
const SIGNUP_DEVICE_WINDOW_MS = 10 * 60 * 1000;
const SIGNUP_DEVICE_MAX = 5;
/** Par salon : 30 inscriptions par heure, tous appareils confondus. */
const SIGNUP_SALON_WINDOW_MS = 60 * 60 * 1000;
const SIGNUP_SALON_MAX = 30;
/** Les traces d'inscription plus vieilles que cela sont effacées. */
const SIGNUP_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Inscription publique (QR du comptoir). Un numéro déjà connu ne donne jamais accès à la carte :
 * le client la demande au comptoir. Pas de contexte utilisateur : appelée par une action publique.
 */
export async function joinLoyalty(
  x: Executor,
  raw: z.input<typeof joinLoyaltySchema> & { ipHash: string },
): Promise<{ status: "created"; token: string } | { status: "existing" }> {
  const input = joinLoyaltySchema.parse(raw);
  // Robot : on fait comme si de rien n'était.
  if (input.website) return { status: "existing" };
  const key = phoneKey(input.phone);
  if (!key) throw new DomainError("Numéro de téléphone invalide.");

  // Verrou par appareil : deux inscriptions simultanées ne contournent pas le plafond.
  await x.execute(sql`select pg_advisory_xact_lock(hashtext(${raw.ipHash}))`);

  const [salon] = await x.select({ settings: salons.settings }).from(salons).where(eq(salons.id, input.salonId));
  if (!salon || !loyaltyConfig(salon.settings.loyalty).enabled) {
    throw new DomainError("Ce salon n'a pas de carte de fidélité active.");
  }

  const now = Date.now();
  // Purge opportuniste des traces anciennes.
  await x.delete(loyaltySignups).where(lt(loyaltySignups.createdAt, new Date(now - SIGNUP_RETENTION_MS)));

  const [device] = await x
    .select({ n: sql`count(*)`.mapWith(Number) })
    .from(loyaltySignups)
    .where(
      and(eq(loyaltySignups.ipHash, raw.ipHash), gt(loyaltySignups.createdAt, new Date(now - SIGNUP_DEVICE_WINDOW_MS))),
    );
  if ((device?.n ?? 0) >= SIGNUP_DEVICE_MAX) {
    throw new DomainError("Trop d'inscriptions depuis cet appareil. Réessayez dans quelques minutes.");
  }
  const [bySalon] = await x
    .select({ n: sql`count(*)`.mapWith(Number) })
    .from(loyaltySignups)
    .where(
      and(
        eq(loyaltySignups.salonId, input.salonId),
        gt(loyaltySignups.createdAt, new Date(now - SIGNUP_SALON_WINDOW_MS)),
      ),
    );
  if ((bySalon?.n ?? 0) >= SIGNUP_SALON_MAX) {
    throw new DomainError("Trop d'inscriptions en ce moment. Demandez votre carte au comptoir.");
  }
  await x.insert(loyaltySignups).values({ salonId: input.salonId, ipHash: raw.ipHash });

  // Verrou par numéro : deux inscriptions simultanées ne créent pas deux fois la même fiche.
  await x.execute(sql`select pg_advisory_xact_lock(hashtext(${input.salonId + ":" + key}))`);

  const [existing] = await x
    .select({ id: customers.id })
    .from(customers)
    .where(
      and(
        eq(customers.salonId, input.salonId),
        isNull(customers.deletedAt),
        sql`regexp_replace(coalesce(${customers.phone}, ''), '\\D', '', 'g') in (${key}, ${"221" + key}, ${"00221" + key})`,
      ),
    )
    .limit(1);
  if (existing) return { status: "existing" };

  // Lien de parrainage : un code inconnu ou d'un client supprimé ne rattache simplement à personne.
  let referredById: string | null = null;
  if (input.referralCode) {
    const [referrer] = await x
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.salonId, input.salonId),
          eq(customers.referralCode, input.referralCode),
          isNull(customers.deletedAt),
        ),
      )
      .limit(1);
    referredById = referrer?.id ?? null;
  }

  const [created] = await x
    .insert(customers)
    .values({
      salonId: input.salonId,
      firstName: input.firstName,
      phone: formatPhone(key),
      marketingConsent: input.consent,
      referredById,
    })
    .returning({ token: customers.loyaltyToken });
  return { status: "created", token: created.token };
}
