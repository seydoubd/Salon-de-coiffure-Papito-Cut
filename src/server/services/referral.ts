import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { ReferralSide } from "@/lib/domain/referral";
import { customers, loyaltyEntries } from "@/server/db/schema";
import { getLoyaltySettings, qualifyingSale } from "@/server/queries/loyalty";
import type { ServiceContext } from "./context";
import { addEntry } from "./loyalty-ledger";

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
  await ctx.db.execute(sql`select pg_advisory_xact_lock(hashtext(${"referral:" + filleulId}))`);

  const [filleul] = await ctx.db
    .select({ id: customers.id, referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, filleulId), eq(customers.salonId, ctx.salonId)));
  if (!filleul) return;

  // Parrain valide = client du même salon. Supprimé après coup, il garde le parrainage déjà donné.
  let parrainId: string | null = null;
  if (filleul.referredById) {
    const [p] = await ctx.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, filleul.referredById), eq(customers.salonId, ctx.salonId)));
    parrainId = p?.id ?? null;
  }
  const sale = parrainId ? await qualifyingSale(ctx.db, ctx.salonId, filleulId) : null;
  const wanted: ReferralKey[] =
    parrainId && sale
      ? [
          { customerId: parrainId, saleId: sale.id, side: "PARRAIN", otherId: filleulId },
          { customerId: filleulId, saleId: sale.id, side: "FILLEUL", otherId: parrainId },
        ]
      : [];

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
  const config = await getLoyaltySettings(ctx.salonId, ctx.db);
  const alreadyGranted = held.some((h) => h.net > 0);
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
