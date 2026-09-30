"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, formatNumber } from "@/lib/format";

export type SeriesPoint = { label: string; fullLabel: string; value: number; count?: number };

function compact(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)} M`;
  if (v >= 1000) return `${Math.round(v / 1000)} k`;
  return String(v);
}

/** CA par jour / par mois : barres fines, une seule série (couleur de marque). */
export function RevenueChart({
  data,
  currency = "FCFA",
  height = 260,
}: {
  data: SeriesPoint[];
  currency?: string;
  height?: number;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            interval="preserveStartEnd"
            minTickGap={12}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={44}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickFormatter={compact}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.7 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as SeriesPoint;
              return (
                <div className="border-border bg-card rounded-[10px] border px-3 py-2 text-sm shadow-lg">
                  <div className="text-muted-foreground font-semibold capitalize">{p.fullLabel}</div>
                  <div className="mt-0.5 text-base font-extrabold">{formatMoney(p.value, currency)}</div>
                  {p.count !== undefined && (
                    <div className="text-muted-foreground">{formatNumber(p.count)} vente(s)</div>
                  )}
                </div>
              );
            }}
          />
          <Bar dataKey="value" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
