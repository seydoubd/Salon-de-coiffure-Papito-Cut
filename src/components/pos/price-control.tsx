"use client";
import { PencilLine } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatNumber } from "@/lib/format";

/** Prix d'une ligne du panier, modifiable (avec le code PIN d'un responsable pour un caissier). */
export function PriceControl({
  listPrice,
  price,
  currency,
  onChange,
}: {
  listPrice: number;
  price: number;
  currency: string;
  onChange: (price: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(String(price));
  const changed = price !== listPrice;
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setRaw(String(price));
      }}
    >
      <PopoverTrigger asChild>
        <button
          className="hover:text-foreground inline-flex items-center gap-1 underline-offset-2 hover:underline"
          aria-label="Modifier le prix"
          data-testid="edit-price"
        >
          {changed && <span className="line-through opacity-60">{formatNumber(listPrice)}</span>}
          <span className={changed ? "text-brand" : undefined}>
            {formatNumber(price)} {currency}
          </span>
          <PencilLine className="size-3.5 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Math.max(0, Math.round(Number(raw) || 0));
            setOpen(false);
            if (v !== price) onChange(v);
          }}
        >
          <div className="text-sm font-semibold">Prix pour ce client</div>
          <Input
            inputMode="numeric"
            value={raw}
            onChange={(e) => setRaw(e.target.value.replace(/\D/g, ""))}
            autoFocus
            data-testid="price-input"
          />
          <div className="flex gap-2">
            {changed && (
              <Button type="button" variant="ghost" size="sm" onClick={() => (setOpen(false), onChange(listPrice))}>
                Prix normal ({formatNumber(listPrice)})
              </Button>
            )}
            <Button type="submit" size="sm" className="ml-auto">
              Appliquer
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
