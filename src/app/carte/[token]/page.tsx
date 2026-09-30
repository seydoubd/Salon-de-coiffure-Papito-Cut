import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CARD_STATE_LABELS } from "@/lib/domain/cards";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getSharedCard } from "@/server/queries/cards";

export const metadata: Metadata = { title: "Mon forfait", robots: { index: false, follow: false } };

/** Suivi du forfait par le client : page publique en lecture seule, ouverte via son lien ou le QR du reçu. */
export default async function SharedCardPage({ params }: PageProps<"/carte/[token]">) {
  const { token } = await params;
  const card = await getSharedCard(token);
  if (!card) notFound();
  const tz = card.salon.timezone;
  const used = card.totalSessions - card.remainingSessions;
  const active = card.state === "ACTIVE";

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{card.salon.name}</div>
          {card.salon.address && <div className="text-muted-foreground text-sm">{card.salon.address}</div>}
        </div>

        <section className="rounded-asym bg-card border p-6 shadow-sm" data-testid="shared-card">
          <div className="kicker">Forfait de {card.firstName}</div>
          <h1 className="mt-1 flex items-center gap-2 text-lg font-extrabold uppercase">
            <Ticket className="text-brand size-5 shrink-0" /> {card.name}
          </h1>
          <div className="mt-6 text-center">
            <div className="tabular text-6xl font-black tracking-[-0.04em]" data-testid="shared-remaining">
              {card.remainingSessions}
            </div>
            <div className="text-muted-foreground font-semibold">
              séance{card.remainingSessions > 1 ? "s" : ""} restante{card.remainingSessions > 1 ? "s" : ""} sur{" "}
              {card.totalSessions}
            </div>
          </div>
          <div className="mt-4 flex gap-1" aria-hidden>
            {Array.from({ length: card.totalSessions }, (_, i) => (
              <span key={i} className={cn("h-2.5 flex-1 rounded-full", i < used ? "bg-brand" : "bg-muted")} />
            ))}
          </div>
          <div className="text-muted-foreground mt-4 flex flex-wrap justify-between gap-2 text-sm">
            <span>Payé le {formatDate(card.purchasedAt, "d MMM yyyy", tz)}</span>
            {card.expiresAt && <span>Valable jusqu&apos;au {formatDate(card.expiresAt, "d MMM yyyy", tz)}</span>}
          </div>
          {!active && (
            <p className="bg-warning-soft text-warning mt-4 rounded-[10px] p-3 text-center text-sm font-semibold">
              {CARD_STATE_LABELS[card.state]}
            </p>
          )}
        </section>

        {card.uses.length > 0 && (
          <section className="rounded-asym-sm bg-card border p-5">
            <h2 className="text-sm font-bold">Séances utilisées</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {card.uses.map((u, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">
                    <span className="font-semibold">{formatDate(u.createdAt, "d MMM yyyy", tz)}</span> · {u.serviceName}
                  </span>
                  <span className="text-muted-foreground shrink-0">
                    {u.sessions > 1 ? `${u.sessions} séances` : "1 séance"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {card.salon.phone && (
          <a
            href={`tel:${card.salon.phone.replace(/\s+/g, "")}`}
            className="text-muted-foreground text-center text-sm font-semibold hover:underline"
          >
            Réserver : {card.salon.phone}
          </a>
        )}
      </div>
    </main>
  );
}
