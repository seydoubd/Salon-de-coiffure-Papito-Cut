import Link from "next/link";
import { PaymentMethodIcon } from "@/components/shared/payment-method-icon";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "@/lib/domain/constants";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type RegisterPaymentsData = {
  byMethod: { method: PaymentMethod; amount: number; count: number }[];
  digital: {
    id: string;
    method: PaymentMethod;
    kind: string;
    amount: number;
    reference: string | null;
    createdAt: Date;
    saleId: string;
    saleNumber: number;
    customerName: string | null;
  }[];
};

/** Total encaissé par moyen de paiement sur la journée de caisse. */
export function PaymentTotals({
  data,
  currency,
  compact = false,
}: {
  data: RegisterPaymentsData;
  currency: string;
  compact?: boolean;
}) {
  const total = (m: PaymentMethod) => data.byMethod.find((r) => r.method === m);
  return (
    <div className={cn("grid grid-cols-2 gap-2", !compact && "sm:grid-cols-4 sm:gap-3")} data-testid="payment-totals">
      {PAYMENT_METHODS.map((m) => {
        const row = total(m);
        return (
          <div key={m} className="rounded-asym-sm border-border bg-card border p-3" data-testid={`payment-total-${m}`}>
            <div className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold">
              <PaymentMethodIcon method={m} className="size-4" />
              {PAYMENT_METHOD_LABELS[m]}
            </div>
            <div className="tabular mt-1 text-lg font-extrabold">
              {formatNumber(row?.amount ?? 0)} <span className="text-xs font-bold opacity-55">{currency}</span>
            </div>
            <div className="text-muted-foreground text-[11px]">
              {m === "CASH" ? "Dans le tiroir" : `${row?.count ?? 0} paiement${(row?.count ?? 0) > 1 ? "s" : ""}`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Liste des paiements Wave, Orange Money et carte : ils ne passent pas par le tiroir. */
export function DigitalPaymentsList({ data, tz }: { data: RegisterPaymentsData; tz: string }) {
  if (!data.digital.length)
    return (
      <p className="text-muted-foreground py-4 text-center text-sm">
        Aucun paiement Wave, Orange Money ou carte pour le moment.
      </p>
    );
  return (
    <ul className="divide-border divide-y" data-testid="digital-payments">
      {data.digital.map((p) => (
        <li key={p.id} className="flex items-center gap-3 py-2 text-sm" data-testid="digital-payment">
          <span className="tabular w-11 shrink-0 font-semibold">{formatDate(p.createdAt, "HH:mm", tz)}</span>
          <PaymentMethodIcon method={p.method} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <Link href={`/ventes/${p.saleId}`} className="block truncate font-semibold hover:underline">
              {p.customerName || `Vente n° ${p.saleNumber}`}
            </Link>
            <span className="text-muted-foreground block truncate text-xs">
              {p.method === "ORANGE_MONEY" ? "OM" : PAYMENT_METHOD_LABELS[p.method]}
              {p.kind === "REFUND" ? " · remboursement" : ""}
              {p.reference ? ` · réf. ${p.reference}` : ""}
            </span>
          </span>
          <span className={cn("tabular shrink-0 font-bold", p.amount < 0 && "text-destructive")}>
            {p.amount < 0 ? "−" : ""}
            {formatNumber(Math.abs(p.amount))}
          </span>
        </li>
      ))}
    </ul>
  );
}
