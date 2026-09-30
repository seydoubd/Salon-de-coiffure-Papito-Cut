import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type BarListItem = { label: string; value: number; sub?: string; color?: string };

/** Barres horizontales en HTML, étiquetées directement (lisibles sans légende). */
export function BarList({
  items,
  currency = "FCFA",
  empty = "Aucune donnée sur la période.",
  valueFormat = "money",
}: {
  items: BarListItem[];
  currency?: string;
  empty?: string;
  valueFormat?: "money" | "number";
}) {
  if (!items.length) return <p className="text-muted-foreground py-8 text-center text-sm">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((item) => (
        <li
          key={item.label}
          className="group"
          title={`${item.label} : ${formatNumber(item.value)}${valueFormat === "money" ? ` ${currency}` : ""}`}
        >
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-semibold">
              {item.label}
              {item.sub && <span className="text-muted-foreground ml-2 font-medium">{item.sub}</span>}
            </span>
            <span className="tabular shrink-0 font-bold">
              {formatNumber(item.value)}
              {valueFormat === "money" && <span className="ml-1 text-xs font-semibold opacity-55">{currency}</span>}
            </span>
          </div>
          <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
            <div
              className={cn("h-full rounded-full transition-all group-hover:opacity-80")}
              style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: item.color ?? "var(--chart-1)" }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
