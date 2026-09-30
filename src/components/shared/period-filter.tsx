"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PERIOD_LABELS, type PeriodKey } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

/** Sélecteur de période (onglets soulignés) synchronisé avec l'URL. */
export function PeriodFilter({
  value,
  from,
  to,
  periods = ["today", "yesterday", "week", "month", "year", "custom"],
}: {
  value: PeriodKey;
  from?: string;
  to?: string;
  periods?: PeriodKey[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [custom, setCustom] = useState({ from: from ?? "", to: to ?? "" });

  function apply(next: Record<string, string | null>) {
    const sp = new URLSearchParams(params.toString());
    sp.delete("page");
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    startTransition(() => router.push(`${pathname}?${sp.toString()}`, { scroll: false }));
  }

  return (
    <div className={cn("flex flex-col gap-3", pending && "opacity-70")}>
      <div className="border-border -mx-1 flex gap-5 overflow-x-auto border-b px-1">
        {periods.map((p) => (
          <button
            key={p}
            onClick={() =>
              apply({
                period: p,
                from: p === "custom" ? custom.from || null : null,
                to: p === "custom" ? custom.to || null : null,
              })
            }
            className={cn(
              "relative pb-3 text-[14px] tracking-[0.01em] whitespace-nowrap transition-colors",
              value === p ? "text-foreground font-bold" : "text-muted-foreground hover:text-foreground font-medium",
            )}
          >
            {PERIOD_LABELS[p]}
            {value === p && <span className="bg-brand absolute inset-x-0 -bottom-px h-[2.5px] rounded" />}
          </button>
        ))}
      </div>
      {value === "custom" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-muted-foreground flex flex-col gap-1 text-xs font-semibold">
            Du
            <Input
              type="date"
              value={custom.from}
              onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
              className="w-44"
            />
          </label>
          <label className="text-muted-foreground flex flex-col gap-1 text-xs font-semibold">
            Au
            <Input
              type="date"
              value={custom.to}
              onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
              className="w-44"
            />
          </label>
          <Button
            variant="outline"
            onClick={() => apply({ period: "custom", from: custom.from || null, to: custom.to || null })}
          >
            Appliquer
          </Button>
        </div>
      )}
    </div>
  );
}
