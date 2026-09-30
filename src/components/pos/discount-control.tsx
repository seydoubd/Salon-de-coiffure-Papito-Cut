"use client";
import { BadgePercent, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DiscountDraft } from "./use-cart";

export function DiscountControl({
  value,
  onChange,
  subtotal,
}: {
  value: DiscountDraft;
  onChange: (d: DiscountDraft) => void;
  subtotal: number;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"AMOUNT" | "PERCENT">(value?.type ?? "PERCENT");
  const [raw, setRaw] = useState(value ? String(value.value) : "");

  function apply(t: "AMOUNT" | "PERCENT", v: number) {
    const clamped = t === "PERCENT" ? Math.min(100, Math.max(0, v)) : Math.min(subtotal, Math.max(0, Math.round(v)));
    onChange(clamped > 0 ? { type: t, value: clamped } : null);
    setOpen(false);
  }

  const presets = type === "PERCENT" ? [5, 10, 15, 20] : [500, 1000, 2000, 5000];

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          setType(value?.type ?? "PERCENT");
          setRaw(value ? String(value.value) : "");
        }
      }}
    >
      <div className="flex items-center gap-1">
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className={cn("px-2", value && "text-brand")}>
            <BadgePercent />
            {value
              ? value.type === "PERCENT"
                ? `Réduction ${value.value} %`
                : `Réduction ${formatNumber(value.value)}`
              : "Ajouter une réduction"}
          </Button>
        </PopoverTrigger>
        {value && (
          <Button variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Retirer la réduction">
            <X />
          </Button>
        )}
      </div>
      <PopoverContent className="w-80" align="start">
        <div className="bg-muted grid grid-cols-2 gap-1 rounded-[10px] p-1">
          {(["PERCENT", "AMOUNT"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={cn(
                "h-10 rounded-lg text-sm font-bold",
                type === t ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {t === "PERCENT" ? "Pourcentage" : "Montant"}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {presets.map((p) => (
            <Button key={p} variant="outline" size="sm" onClick={() => apply(type, p)}>
              {type === "PERCENT" ? `${p} %` : formatNumber(p)}
            </Button>
          ))}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            apply(type, Number(raw.replace(",", ".")) || 0);
          }}
        >
          <Input
            inputMode="decimal"
            value={raw}
            onChange={(e) => setRaw(e.target.value.replace(/[^\d.,]/g, ""))}
            placeholder={type === "PERCENT" ? "Ex. 10" : "Ex. 2500"}
            autoFocus
          />
          <Button type="submit">Appliquer</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
