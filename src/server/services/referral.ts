import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { can } from "@/lib/domain/permissions";
import { referralSince } from "@/lib/domain/loyalty";
import { referralLoop, type ReferralSide } from "@/lib/domain/referral";
import { setReferrerSchema } from "@/lib/validators/loyalty";
import type { Executor } from "@/server/db";
import { customers, loyaltyEntries, sales } from "@/server/db/schema";
import { getLoyaltySettings, hasPaidSale, qualifyingSale } from "@/server/queries/loyalty";
import { audit } from "./audit";
import { DomainError, type ServiceContext } from "./context";
import { addEntry } from "./loyalty-ledger";

/** Espaces de verrous consultatifs (premier argument de pg_advisory_xact_lock), distincts des autres usages. */
const LOCK_REFERRAL_SYNC = 4242;
const LOCK_REFERRAL_SALON = 4243;

type ReferralKey = { customerId: string; saleId: string | null; side: ReferralSide | null; otherId: string | null };
const keyOf = (k: ReferralKey) => `${k.customerId}|${k.saleId}|${k.side}|${k.otherId}`;

/**
 * Remet le parrainage d'un filleul en accord avec son état actuel (idempotent).
 * État voulu : si le filleul a un parrain et une vente qualifiante, +1 au parrain et +1 au filleul sur cette vente.
 * Les lignes en trop sont contrepassées ; les manquantes sont écrites si le programme et le parrainage sont actifs,
 * ou si le parrainage était déjà donné (il se déplace, il n'est jamais créé programme coupé).
 */
export async function syncReferral(ctx: ServiceContext, filleulId: string) {
  // Deux recalculs simultanés du même filleul ne donnent pas deux fois les tampons.
  await ctx.db.execute(sql`select pg_advisory_xact_lock(${LOCK_REFERRAL_SYNC}, hashtext(${filleulId}))`);

  const [filleul] = await ctx.db
    .select({ id: customers.id, referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, filleulId), eq(customers.salonId, ctx.salonId)));
  if (!filleul) return;

  // Parrain valide = client du même salon. Supprimé après coup, il garde le parrainage déjà donné.
  let parrainId: string | null = null;
  let parrainDeleted = false;
  if (filleul.referredById) {
    const [p] = await ctx.db
      .select({ id: customers.id, deletedAt: customers.deletedAt })
      .from(customers)
      .where(and(eq(customers.id, filleul.referredById), eq(customers.salonId, ctx.salonId)));
    parrainId = p?.id ?? null;
    parrainDeleted = !!p?.deletedAt;
  }
  // Lignes de ce parrainage : celles du filleul côté FILLEUL, et celles de ses parrains (actuel ou anciens) côté PARRAIN.
  const held = await ctx.db
    .select({
      customerId: loyaltyEntries.customerId,
      saleId: loyaltyEntries.saleId,
      side: loyaltyEntries.referralSide,
      otherId: loyaltyEntries.referralCustomerId,
      net: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number),
    })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, ctx.salonId),
        inArray(loyaltyEntries.kind, ["REFERRAL", "REFERRAL_REVERSAL"]),
        or(
          and(eq(loyaltyEntries.customerId, filleulId), eq(loyaltyEntries.referralSide, "FILLEUL")),
          and(eq(loyaltyEntries.referralCustomerId, filleulId), eq(loyaltyEntries.referralSide, "PARRAIN")),
        ),
      ),
    )
    .groupBy(
      loyaltyEntries.customerId,
      loyaltyEntries.saleId,
      loyaltyEntries.referralSide,
      loyaltyEntries.referralCustomerId,
    );

  const config = await getLoyaltySettings(ctx.salonId, ctx.db);
  const alreadyGranted = held.some((h) => h.net > 0);
  // Un parrain supprimé ne reçoit pas de nouveau tampon ; un parrainage déjà donné suit ses règles habituelles.
  if (parrainDeleted && !alreadyGranted) parrainId = null;
  // Pas de rattrapage : seules les visites depuis la mise en route du parrainage comptent. Un parrainage déjà donné
  // garde sa vente (et suit la suivante si elle tombe) même si le parrainage a été coupé puis remis entre-temps.
  let since = referralSince(config);
  if (alreadyGranted) {
    const grantedSaleIds = held.filter((h) => h.net > 0 && h.saleId).map((h) => h.saleId as string);
    const [oldest] = grantedSaleIds.length
      ? await ctx.db
          .select({ at: sql<Date>`min(${sales.createdAt})` })
          .from(sales)
          .where(inArray(sales.id, grantedSaleIds))
      : [];
    if (oldest?.at) since = new Date(oldest.at);
  }
  const sale = parrainId ? await qualifyingSale(ctx.db, ctx.salonId, filleulId, since) : null;
  const wanted: ReferralKey[] =
    parrainId && sale
      ? [
          { customerId: parrainId, saleId: sale.id, side: "PARRAIN", otherId: filleulId },
          { customerId: filleulId, saleId: sale.id, side: "FILLEUL", otherId: parrainId },
        ]
      : [];

  const now = new Date();
  const wantedKeys = new Set(wanted.map(keyOf));
  for (const h of held) {
    if (h.net > 0 && !wantedKeys.has(keyOf(h))) {
      await addEntry(ctx, {
        customerId: h.customerId,
        delta: -h.net,
        kind: "REFERRAL_REVERSAL",
        saleId: h.saleId,
        occurredAt: now,
        referralSide: h.side,
        referralCustomerId: h.otherId,
      });
    }
  }

  if (!sale || wanted.length === 0) return;
  if (!(config.enabled && config.referralEnabled) && !alreadyGranted) return;
  for (const w of wanted) {
    if (held.some((h) => h.net > 0 && keyOf(h) === keyOf(w))) continue;
    await addEntry(ctx, {
      customerId: w.customerId,
      delta: 1,
      kind: "REFERRAL",
      saleId: w.saleId,
      occurredAt: sale.createdAt,
      referralSide: w.side,
      referralCustomerId: w.otherId,
    });
  }
}

/** Le parrain proposé, puis son parrain, et ainsi de suite (100 niveaux au plus). */
async function referrerChain(x: Executor, salonId: string, startId: string): Promise<string[]> {
  const rows = await x.execute<{ id: string }>(sql`
    with recursive chain(id, depth) as (
      select ${startId}::uuid, 0
      union all
      select c.referred_by_id, chain.depth + 1
      from customers c join chain on c.id = chain.id
      where c.salon_id = ${salonId} and c.referred_by_id is not null and chain.depth < 100
    )
    select id from chain`);
  return Array.from(rows, (r) => r.id);
}

/**
 * « Parrainé par » (choisir, changer ou retirer).
 * Tant que le client n'a aucune vente qualifiante : toute personne avec `customers.manage` (contrôlé par l'action).
 * Ensuite : propriétaire ou gérant (`loyalty.adjust`), motif obligatoire ; les tampons de parrainage suivent.
 */
export async function setReferrer(ctx: ServiceContext, raw: z.input<typeof setReferrerSchema>) {
  const input = setReferrerSchema.parse(raw);
  const config = await getLoyaltySettings(ctx.salonId, ctx.db);
  if (!(config.enabled && config.referralEnabled)) throw new DomainError("Le parrainage n'est pas activé.");
  // Deux changements de parrain simultanés (A->B et B->A) se suivent : la vérification de boucle voit l'état à jour.
  await ctx.db.execute(sql`select pg_advisory_xact_lock(${LOCK_REFERRAL_SALON}, hashtext(${ctx.salonId}))`);
  const [c] = await ctx.db
    .select({ id: customers.id, firstName: customers.firstName, referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)))
    .for("update");
  if (!c) throw new DomainError("Client introuvable.");
  if ((c.referredById ?? null) === input.referrerId) return;

  let referrerName: string | null = null;
  if (input.referrerId) {
    if (input.referrerId === c.id) throw new DomainError("Un client ne peut pas être son propre parrain.");
    const [p] = await ctx.db
      .select({ id: customers.id, firstName: customers.firstName })
      .from(customers)
      .where(and(eq(customers.id, input.referrerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)));
    if (!p) throw new DomainError("Parrain introuvable.");
    if (referralLoop(c.id, await referrerChain(ctx.db, ctx.salonId, p.id))) {
      throw new DomainError(
        `${p.firstName} a déjà été parrainé, directement ou non, par ce client : boucle impossible.`,
      );
    }
    referrerName = p.firstName;
  }

  const note = input.note?.trim() || null;
  // « Déjà venu » = une vente payée non annulée, quelle qu'en soit la date ou le contenu.
  const paid = await hasPaidSale(ctx.db, ctx.salonId, c.id);
  if (paid) {
    if (!can(ctx.role, "loyalty.adjust")) {
      throw new DomainError("Ce client est déjà venu : seul le propriétaire ou le gérant peut changer son parrain.");
    }
    if (!note || note.length < 3) throw new DomainError("Indiquez le motif du changement.");
  }

  let previousName: string | null = null;
  if (c.referredById) {
    const [prev] = await ctx.db
      .select({ firstName: customers.firstName })
      .from(customers)
      .where(and(eq(customers.id, c.referredById), eq(customers.salonId, ctx.salonId)));
    previousName = prev?.firstName ?? null;
  }

  await ctx.db.update(customers).set({ referredById: input.referrerId }).where(eq(customers.id, c.id));
  await audit(ctx, "loyalty.referrer", "customer", c.id, {
    customer: c.firstName,
    from: previousName,
    to: referrerName,
    note,
  });
  await syncReferral(ctx, c.id);
}

/** Nouveau code de parrainage : l'ancien lien ne rattache plus personne. */
export async function regenerateReferralCode(ctx: ServiceContext, customerId: string): Promise<string> {
  // Deux essais au plus : un code déjà pris dans le salon (violation d'unicité) est retiré au sort une fois.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // Point de sauvegarde : l'échec d'un essai n'abîme pas la transaction en cours.
      const [row] = await ctx.db.transaction((tx) =>
        tx
          .update(customers)
          .set({ referralCode: sql`substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)` })
          .where(and(eq(customers.id, customerId), eq(customers.salonId, ctx.salonId)))
          .returning({ code: customers.referralCode, firstName: customers.firstName }),
      );
      if (!row) throw new DomainError("Client introuvable.");
      await audit(ctx, "loyalty.referral_code", "customer", customerId, { customer: row.firstName });
      return row.code;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new DomainError("Impossible de générer un nouveau code pour le moment, réessayez.");
}

function isUniqueViolation(e: unknown): boolean {
  const code = (e as { code?: string; cause?: { code?: string } } | null) ?? {};
  return code.code === "23505" || code.cause?.code === "23505";
}
