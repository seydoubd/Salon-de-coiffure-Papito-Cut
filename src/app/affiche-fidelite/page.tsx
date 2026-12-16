import type { Metadata } from "next";
import { PrintButton } from "@/components/loyalty/print-button";
import { QrCode } from "@/components/printing/qr-code";
import { appBaseUrl, loyaltyJoinUrl } from "@/server/app-url";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { getLoyaltySettings } from "@/server/queries/loyalty";
import { getSalonProfile } from "@/server/queries/records";

export const metadata: Metadata = { title: "Affiche fidélité" };

/** Affiche du comptoir à imprimer : hors de la coque de l'application, comme le reçu. */
export default async function LoyaltyPosterPage({ searchParams }: PageProps<"/affiche-fidelite">) {
  const { salon } = await requirePageAuth(["settings.salon"]);
  const [config, base, profile] = await Promise.all([
    getLoyaltySettings(salon.id),
    appBaseUrl(),
    getSalonProfile(salon.id),
  ]);
  const autoPrint = param(await searchParams, "print") === "1";
  return (
    <div className="bg-muted min-h-dvh py-6 print:bg-white print:py-0">
      <PrintButton autoPrint={autoPrint} />
      <main
        className="mx-auto flex max-w-xl flex-col items-center gap-5 bg-white p-10 text-center text-black print:max-w-none"
        data-testid="loyalty-poster"
      >
        <h1 className="text-3xl font-black uppercase">{profile?.name ?? salon.name}</h1>
        <QrCode
          value={loyaltyJoinUrl(base, salon.id)}
          className="w-full max-w-md"
          label="QR d'inscription à la carte fidélité"
        />
        <p className="text-2xl font-bold">Scanne et récupère ta carte fidélité</p>
        <p className="text-lg">
          Chaque coupe = 1 tampon. {config.stampsForReward} tampons = ta coupe offerte.
        </p>
      </main>
    </div>
  );
}
