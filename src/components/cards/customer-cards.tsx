import { Ticket } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CARD_STATE_LABELS, type CardState } from "@/lib/domain/cards";
import { formatDate, formatNumber, formatSaleNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CustomerCardRow } from "@/server/queries/cards";

const STATE_BADGE: Record<CardState, "success" | "default" | "warning" | "destructive"> = {
  ACTIVE: "success",
  USED_UP: "default",
  EXPIRED: "warning",
  CANCELLED: "destructive",
};

/** Cartes d'abonnement de la cliente : solde, validité et séances utilisées. */
export function CustomerCards({
  cards,
  tz,
  currency,
  customerId,
  canSell,
}: {
  cards: CustomerCardRow[];
  tz: string;
  currency: string;
  customerId: string;
  canSell: boolean;
}) {
  if (cards.length === 0) {
    return (
      <Card className="flex flex-wrap items-center gap-4 p-5">
        <Ticket className="size-7 shrink-0 text-faint" />
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">Aucune carte d&apos;abonnement.</p>
        {canSell && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/caisse?client=${customerId}`}>Vendre une carte</Link>
          </Button>
        )}
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <div className="kicker">Abonnements</div>
        <CardTitle className="text-lg">Cartes d&apos;abonnement</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        {cards.map((card) => {
          const used = card.totalSessions - card.remainingSessions;
          return (
            <div
              key={card.id}
              className={cn("rounded-asym-sm border border-border p-4", card.state !== "ACTIVE" && "opacity-70")}
              data-testid="customer-card"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-extrabold uppercase tracking-[0.02em]">
                    <Ticket className="size-4 shrink-0 text-brand" /> {card.name}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    Achetée le {formatDate(card.purchasedAt, "d MMM yyyy", tz)}
                    {card.saleNumber && card.saleId && (
                      <>
                        {" · "}
                        <Link href={`/ventes/${card.saleId}`} className="font-semibold hover:text-brand">
                          {formatSaleNumber(card.saleNumber)}
                        </Link>
                      </>
                    )}
                    {" · "}
                    {formatNumber(card.pricePaid)} {currency}
                  </div>
                </div>
                <Badge variant={STATE_BADGE[card.state]}>{CARD_STATE_LABELS[card.state]}</Badge>
              </div>
              <div className="mt-4 flex items-end justify-between gap-3">
                <div>
                  <span className="tabular text-3xl font-extrabold tracking-[-0.03em]">{card.remainingSessions}</span>
                  <span className="text-sm font-semibold text-muted-foreground"> / {card.totalSessions} séances restantes</span>
                </div>
                {card.expiresAt && (
                  <span className="text-xs text-muted-foreground">Valable jusqu&apos;au {formatDate(card.expiresAt, "d MMM yyyy", tz)}</span>
                )}
              </div>
              <div className="mt-2 flex gap-1" aria-hidden>
                {Array.from({ length: card.totalSessions }, (_, i) => (
                  <span key={i} className={cn("h-2 flex-1 rounded-full", i < used ? "bg-brand" : "bg-muted")} />
                ))}
              </div>
              {card.uses.length > 0 && (
                <ul className="mt-4 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
                  {card.uses.map((u) => (
                    <li key={u.id} className={cn("flex items-baseline justify-between gap-2", u.reversedAt && "line-through opacity-50")}>
                      <Link href={`/ventes/${u.saleId}`} className="min-w-0 truncate hover:text-brand">
                        <span className="font-semibold">{formatDate(u.createdAt, "d MMM", tz)}</span> · {u.serviceName}
                        {u.employeeName && <span className="italic text-muted-foreground"> · {u.employeeName}</span>}
                      </Link>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {u.sessions > 1 ? `${u.sessions} séances` : "1 séance"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
