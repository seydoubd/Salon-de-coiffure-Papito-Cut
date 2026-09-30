import { Receipt } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { Badge } from "@/components/ui/badge";
import { PAYMENT_METHOD_LABELS, SALE_STATUS_LABELS, type PaymentMethod, type SaleStatus } from "@/lib/domain/constants";
import { formatDate } from "@/lib/format";

export type RecentSale = {
  id: string;
  number: number;
  createdAt: Date;
  customerName: string | null;
  total: number;
  status: SaleStatus;
  items: { name: string; employeeName: string | null; quantity: number }[];
  methods: PaymentMethod[];
};

export function RecentActivity({
  sales,
  tz,
  currency,
  linkable = true,
}: {
  sales: RecentSale[];
  tz: string;
  currency: string;
  linkable?: boolean;
}) {
  if (!sales.length) {
    return (
      <EmptyState
        icon={Receipt}
        title="Aucune vente pour le moment"
        description="Les ventes encaissées apparaîtront ici."
      />
    );
  }
  return (
    <ul className="divide-border divide-y">
      {sales.map((s) => {
        const stylists = [...new Set(s.items.map((i) => i.employeeName).filter(Boolean))];
        const content = (
          <div className="flex items-start gap-4 py-3.5">
            <span className="tabular text-muted-foreground w-12 shrink-0 pt-0.5 text-sm font-bold">
              {formatDate(s.createdAt, "HH:mm", tz)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-bold">{s.customerName ?? "Client de passage"}</div>
              <div className="text-muted-foreground truncate text-sm">
                {s.items.map((i) => (i.quantity > 1 ? `${i.name} ×${i.quantity}` : i.name)).join(" + ")}
              </div>
              {stylists.length > 0 && (
                <div className="text-muted-foreground truncate text-sm italic">{stylists.join(" / ")}</div>
              )}
            </div>
            <div className="shrink-0 text-right">
              <Money
                amount={s.total}
                currency={currency}
                className={s.status === "CANCELLED" ? "line-through opacity-50" : ""}
              />
              <div className="mt-1 flex justify-end gap-1">
                {s.status !== "COMPLETED" ? (
                  <Badge variant={s.status === "CANCELLED" ? "destructive" : "warning"}>
                    {SALE_STATUS_LABELS[s.status]}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground text-xs font-semibold">
                    {s.methods.map((m) => PAYMENT_METHOD_LABELS[m]).join(" + ")}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
        return (
          <li key={s.id}>
            {linkable ? (
              <Link
                href={`/ventes/${s.id}`}
                className="hover:bg-muted/60 -mx-2 block rounded-[10px] px-2 transition-colors"
              >
                {content}
              </Link>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ul>
  );
}
