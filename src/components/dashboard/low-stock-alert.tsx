import { AlertTriangle, ArrowRight } from "lucide-react";
import Link from "next/link";
import { getLowStock, getStockSummary } from "@/server/queries/stock";

/** Rappel des produits à racheter (stock au seuil d'alerte ou épuisé). */
export async function LowStockAlert({ salonId }: { salonId: string }) {
  const [items, { low }] = await Promise.all([getLowStock(salonId, 5), getStockSummary(salonId)]);
  if (!items.length) return null;
  return (
    <Link
      href="/stock"
      className="rounded-asym-sm border-warning/50 bg-warning/10 hover:bg-warning/15 flex items-center gap-3 border px-4 py-3 transition"
      data-testid="low-stock-alert"
    >
      <AlertTriangle className="text-warning size-5 shrink-0" />
      <div className="min-w-0 flex-1 text-sm">
        <span className="font-bold">{low === 1 ? "1 produit à racheter" : `${low} produits à racheter`}</span>
        <span className="text-muted-foreground">
          {" "}
          · {items.map((i) => `${i.name} (${i.stockQuantity})`).join(", ")}
          {low > items.length && "…"}
        </span>
      </div>
      <ArrowRight className="text-muted-foreground size-4 shrink-0" />
    </Link>
  );
}
