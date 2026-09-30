import { Ticket } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CARD_STATE_LABELS, type CardState } from "@/lib/domain/cards";
import { formatDate, formatNumber, formatSaleNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CustomerCardRow } from "@/server/queries/cards";
import { AdjustSessionsButton, ShareCardButton } from "./card-actions";

const STATE_BADGE: Record<CardState, "success" | "default" | "warning" | "destructive"> = {
  ACTIVE: "success",
  USED_UP: "default",
  EXPIRED: "warning",
  CANCELLED: "destructive",
};

/** Forfaits prépayés du client : solde, validité et séances utilisées. */
export function CustomerCards({
  cards,
  tz,
  currency,
  customerId,
  canSell,
  canAdjust,
  baseUrl,
  customer,
  salonName,
}: {
  cards: CustomerCardRow[];
  tz: string;
  currency: string;
  customerId: string;
  canSell: boolean;
  canAdjust: boolean;
  baseUrl: string;
  customer: { firstName: string; phone: string | null };
  salonName: string;
}) {
  if (cards.length === 0) {
    return (
      <Card className="flex flex-wrap items-center gap-4 p-5">
        <Ticket className="text-faint size-7 shrink-0" />
        <p className="text-muted-foreground min-w-0 flex-1 text-sm">Aucun forfait prépayé.</p>
        {canSell && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/caisse?client=${customerId}`}>Payer un forfait</Link>
          </Button>
        )}
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <div className="kicker">Carte client</div>
        <CardTitle className="text-lg">Forfaits prépayés</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        {cards.map((card) => {
          const used = card.totalSessions - card.remainingSessions;
          return (
            <div
              key={card.id}
              className={cn("rounded-asym-sm border-border border p-4", card.state !== "ACTIVE" && "opacity-70")}
              data-testid="customer-card"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-extrabold tracking-[0.02em] uppercase">
                    <Ticket className="text-brand size-4 shrink-0" /> {card.name}
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-xs">
                    Payé le {formatDate(card.purchasedAt, "d MMM yyyy", tz)}
                    {card.saleNumber && card.saleId && (
                      <>
                        {" · "}
                        <Link href={`/ventes/${card.saleId}`} className="hover:text-brand font-semibold">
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
                  <span className="text-muted-foreground text-sm font-semibold">
                    {" "}
                    / {card.totalSessions} séances restantes
                  </span>
                </div>
                {card.expiresAt && (
                  <span className="text-muted-foreground text-xs">
                    Valable jusqu&apos;au {formatDate(card.expiresAt, "d MMM yyyy", tz)}
                  </span>
                )}
              </div>
              <div className="mt-2 flex gap-1" aria-hidden>
                {Array.from({ length: card.totalSessions }, (_, i) => (
                  <span key={i} className={cn("h-2 flex-1 rounded-full", i < used ? "bg-brand" : "bg-muted")} />
                ))}
              </div>
              {card.state !== "CANCELLED" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <ShareCardButton
                    card={card}
                    url={`${baseUrl}/carte/${card.shareToken}`}
                    customerFirstName={customer.firstName}
                    customerPhone={customer.phone}
                    salonName={salonName}
                  />
                  {canAdjust && <AdjustSessionsButton card={card} />}
                </div>
              )}
              {card.adjustments.length > 0 && (
                <ul
                  className="border-border mt-4 flex flex-col gap-1.5 border-t pt-3 text-sm"
                  data-testid="card-adjustments"
                >
                  {card.adjustments.map((a) => (
                    <li key={a.id} className="text-muted-foreground">
                      <span className="text-foreground font-semibold">{formatDate(a.createdAt, "d MMM", tz)}</span> ·
                      Correction {a.previousSessions} → {a.newSessions} : {a.reason}
                      {a.userName && <span className="italic"> · {a.userName}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {card.uses.length > 0 && (
                <ul className="border-border mt-4 flex flex-col gap-1.5 border-t pt-3 text-sm">
                  {card.uses.map((u) => (
                    <li
                      key={u.id}
                      className={cn(
                        "flex items-baseline justify-between gap-2",
                        u.reversedAt && "line-through opacity-50",
                      )}
                    >
                      <Link href={`/ventes/${u.saleId}`} className="hover:text-brand min-w-0 truncate">
                        <span className="font-semibold">{formatDate(u.createdAt, "d MMM", tz)}</span> · {u.serviceName}
                        {u.employeeName && <span className="text-muted-foreground italic"> · {u.employeeName}</span>}
                      </Link>
                      <span className="text-muted-foreground shrink-0 text-xs">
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
