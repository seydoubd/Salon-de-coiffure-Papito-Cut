import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { JoinLoyaltyForm } from "@/components/loyalty/join-form";
import { loyaltyConfig } from "@/lib/domain/loyalty";
import { db } from "@/server/db";
import { salons } from "@/server/db/schema";

export const metadata: Metadata = { title: "Carte fidélité", robots: { index: false, follow: false } };

/** Page ouverte par le QR du comptoir : le client se crée une carte avec son prénom et son numéro. */
export default async function JoinLoyaltyPage({ params }: PageProps<"/fidelite/rejoindre/[salonId]">) {
  const { salonId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(salonId)) notFound();
  const [salon] = await db
    .select({ name: salons.name, settings: salons.settings })
    .from(salons)
    .where(eq(salons.id, salonId));
  if (!salon) notFound();
  const config = loyaltyConfig(salon.settings.loyalty);

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="rounded-asym bg-card mx-auto flex max-w-md flex-col gap-5 border p-6 shadow-sm">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{salon.name}</div>
          <h1 className="mt-2 text-lg font-extrabold">Rejoins la carte fidélité</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Chaque coupe = 1 tampon. {config.stampsForReward} tampons = ta coupe offerte.
          </p>
        </div>
        {config.enabled ? (
          <JoinLoyaltyForm salonId={salonId} />
        ) : (
          <p className="text-muted-foreground text-center">La carte fidélité n&apos;est pas encore ouverte.</p>
        )}
      </div>
    </main>
  );
}
