import { Gift, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KeepCardButton } from "@/components/loyalty/keep-card-button";
import { StampGrid } from "@/components/loyalty/stamp-grid";
import { Button } from "@/components/ui/button";
import { referralCountLabel, referralJoinPath, referralShareHref } from "@/lib/domain/referral";
import { formatDate } from "@/lib/format";
import { appBaseUrl } from "@/server/app-url";
import { getPublicLoyaltyCard } from "@/server/queries/loyalty";

export async function generateMetadata({ params }: PageProps<"/fidelite/[token]">): Promise<Metadata> {
  const { token } = await params;
  const card = await getPublicLoyaltyCard(token);
  return {
    title: "Ma carte fidélité",
    robots: { index: false, follow: false },
    manifest: `/fidelite/${token}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: card?.salon.name ?? "Ma carte", statusBarStyle: "default" },
  };
}

/** Carte de fidélité vue par le client : page publique en lecture seule, ouverte via son lien ou le QR du reçu. */
export default async function LoyaltyCardPage({ params }: PageProps<"/fidelite/[token]">) {
  const { token } = await params;
  const card = await getPublicLoyaltyCard(token);
  if (!card) notFound();
  const { progress } = card;
  const referralLink = card.referral
    ? `${await appBaseUrl()}${referralJoinPath(card.referral.salonId, card.referral.code)}`
    : null;

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{card.salon.name}</div>
          {card.salon.address && <div className="text-muted-foreground text-sm">{card.salon.address}</div>}
        </div>
        <section className="rounded-asym bg-card border p-6 shadow-sm" data-testid="public-loyalty">
          <div className="kicker">Carte fidélité de {card.firstName}</div>
          <h1 className="mt-1 flex items-center gap-2 text-lg font-extrabold uppercase">
            <Gift className="text-brand size-5 shrink-0" />
            {progress.rewards > 0
              ? "Ta coupe offerte t'attend !"
              : `Plus que ${progress.toNext} coupe${progress.toNext > 1 ? "s" : ""}`}
          </h1>
          <StampGrid filled={progress.stamps} total={card.stampsForReward} className="mt-6" />
          {progress.rewards > 1 && (
            <p className="mt-4 text-center font-semibold">{progress.rewards} coupes offertes disponibles</p>
          )}
          {!card.enabled && (
            <p className="text-muted-foreground mt-4 text-center text-sm">Le programme est en pause pour le moment.</p>
          )}
        </section>
        <KeepCardButton />
        {card.referral && referralLink && (
          <section className="rounded-asym bg-card border p-6" data-testid="public-referral">
            <div className="kicker-muted mb-2">Parrainage</div>
            <p className="text-sm">Fais venir un ami : à sa première coupe, vous gagnez chacun un tampon.</p>
            <Button asChild variant="brand" className="mt-4 w-full">
              <a
                href={referralShareHref(card.salon.name, referralLink)}
                target="_blank"
                rel="noreferrer"
                data-testid="referral-share"
              >
                <MessageCircle /> Parraine un ami
              </a>
            </Button>
            <p className="mt-3 text-center text-sm font-semibold" data-testid="referral-count">
              {referralCountLabel(card.referral.count)}
            </p>
          </section>
        )}
        {card.visits.length > 0 && (
          <section className="rounded-asym bg-card border p-6">
            <div className="kicker-muted mb-2">Dernières visites</div>
            <ul className="text-sm">
              {card.visits.map((v) => (
                <li key={v.toISOString()}>{formatDate(v, "EEEE d MMMM yyyy", card.salon.timezone)}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
