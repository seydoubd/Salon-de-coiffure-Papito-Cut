import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { JoinLoyaltyForm } from "@/components/loyalty/join-form";
import { loyaltyConfig } from "@/lib/domain/loyalty";
import { db } from "@/server/db";
import { salons } from "@/server/db/schema";
import { getReferrerFirstName } from "@/server/queries/loyalty";

export const metadata: Metadata = { title: "Carte fidélité", robots: { index: false, follow: false } };

/**
 * Page ouverte par le QR du comptoir, ou par le lien de parrainage d'un client (`?parrain=<code>`) :
 * le client se crée une carte avec son prénom et son numéro.
 */
export default async function JoinLoyaltyPage({ params, searchParams }: PageProps<"/fidelite/rejoindre/[salonId]">) {
  const { salonId } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(salonId)) notFound();
  const [salon] = await db
    .select({ name: salons.name, settings: salons.settings })
    .from(salons)
    .where(eq(salons.id, salonId));
  if (!salon) notFound();
  const config = loyaltyConfig(salon.settings.loyalty);
  const referralCode = typeof sp.parrain === "string" ? sp.parrain.trim().toLowerCase() : undefined;
  // Prénom seulement, et seulement si le parrainage est actif.
  const invitedBy =
    referralCode && config.enabled && config.referralEnabled ? await getReferrerFirstName(salonId, referralCode) : null;

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="rounded-asym bg-card mx-auto flex max-w-md flex-col gap-5 border p-6 shadow-sm">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{salon.name}</div>
          <h1 className="mt-2 text-lg font-extrabold">Rejoins la carte fidélité</h1>
          {invitedBy && (
            <p className="text-brand mt-1 font-semibold" data-testid="join-invited-by">
              Invité par {invitedBy}
            </p>
          )}
          <p className="text-muted-foreground mt-1 text-sm">
            Chaque coupe = 1 tampon. {config.stampsForReward} tampons = ta coupe offerte.
            {invitedBy && " Et un tampon en plus à ta première coupe."}
          </p>
        </div>
        {config.enabled ? (
          <JoinLoyaltyForm salonId={salonId} referralCode={referralCode} />
        ) : (
          <p className="text-muted-foreground text-center">La carte fidélité n&apos;est pas encore ouverte.</p>
        )}
      </div>
    </main>
  );
}
