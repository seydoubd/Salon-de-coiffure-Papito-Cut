"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export type MonthlyPoint = { label: string; fullLabel: string; revenue: number; expenses: number; result: number };

const SERIES = [
  { key: "revenue", label: "Chiffre d'affaires", color: "var(--chart-1)" },
  { key: "expenses", label: "Dépenses", color: "var(--chart-2)" },
] as const;

function compact(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)} M`;
  if (v >= 1000) return `${Math.round(v / 1000)} k`;
  return String(v);
}

/** CA et dépenses par mois, sur un seul axe (même unité). */
export function IncomeExpenseChart({
  data,
  currency = "FCFA",
  height = 260,
}: {
  data: MonthlyPoint[];
  currency?: string;
  height?: number;
}) {
  return (
    <div>
      <div className="text-muted-foreground mb-3 flex flex-wrap gap-4 text-sm">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-2 font-semibold">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} barCategoryGap="24%" barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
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
                const p = payload[0].payload as MonthlyPoint;
                return (
                  <div className="border-border bg-card rounded-[10px] border px-3 py-2 text-sm shadow-lg">
                    <div className="text-muted-foreground font-semibold capitalize">{p.fullLabel}</div>
                    {SERIES.map((s) => (
                      <div key={s.key} className="mt-1 flex items-center justify-between gap-4">
                        <span className="inline-flex items-center gap-2">
                          <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <span className="tabular font-bold">{formatMoney(p[s.key], currency)}</span>
                      </div>
                    ))}
                    <div className="border-border mt-1.5 flex justify-between gap-4 border-t pt-1.5">
                      <span>Résultat</span>
                      <span className={cn("tabular font-extrabold", p.result < 0 && "text-destructive")}>
                        {formatMoney(p.result, currency)}
                      </span>
                    </div>
                  </div>
                );
              }}
            />
            {SERIES.map((s) => (
              <Bar key={s.key} dataKey={s.key} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={22} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
