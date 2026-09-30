"use client";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatMoney, formatNumber } from "@/lib/format";

export const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

export type DonutItem = { key: string; label: string; value: number; color: string };

/** Répartition (ex. moyens de paiement) : anneau + légende chiffrée. */
export function Donut({ items, currency = "FCFA" }: { items: DonutItem[]; currency?: string }) {
  const total = items.reduce((a, i) => a + Math.max(0, i.value), 0);
  if (!total)
    return <p className="text-muted-foreground py-8 text-center text-sm">Aucun encaissement sur la période.</p>;
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative size-40 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={items.filter((i) => i.value > 0)}
              dataKey="value"
              nameKey="label"
              innerRadius="64%"
              outerRadius="100%"
              stroke="var(--card)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {items
                .filter((i) => i.value > 0)
                .map((i) => (
                  <Cell key={i.key} fill={i.color} />
                ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as DonutItem;
                return (
                  <div className="border-border bg-card rounded-[10px] border px-3 py-2 text-sm shadow-lg">
                    <div className="font-semibold">{p.label}</div>
                    <div className="font-extrabold">{formatMoney(p.value, currency)}</div>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="kicker-muted text-[9px]">Total</div>
            <div className="text-sm font-extrabold">{formatNumber(total)}</div>
          </div>
        </div>
      </div>
      <ul className="flex w-full flex-col gap-2.5">
        {items.map((i) => (
          <li key={i.key} className="flex items-center gap-3 text-sm">
            <span className="size-3 shrink-0 rounded-[3px]" style={{ background: i.color }} />
            <span className="font-semibold whitespace-nowrap">{i.label}</span>
            <span className="tabular ml-auto font-bold whitespace-nowrap">{formatNumber(i.value)}</span>
            <span className="text-muted-foreground w-10 text-right text-xs font-semibold">
              {total ? Math.round((Math.max(0, i.value) / total) * 100) : 0} %
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
