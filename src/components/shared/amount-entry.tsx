"use client";
import { useState } from "react";
import { Numpad } from "@/components/pos/numpad";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Saisie d'un montant : champ tapable au clavier (pavé numérique sur mobile) et pavé tactile.
 * Un montant pré-rempli est remplacé dès la première touche, comme sur un terminal de paiement.
 */
export function AmountEntry({
  label,
  value,
  onChange,
  currency,
  testId,
  className,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  currency: string;
  testId?: string;
  className?: string;
}) {
  const [fresh, setFresh] = useState(true);
  const set = (v: number) => {
    setFresh(false);
    onChange(v);
  };
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <label className="rounded-asym-sm border-foreground bg-card focus-within:ring-ring/25 block border p-4 focus-within:ring-4">
        <span className="kicker-muted flex items-center justify-between">
          {label}
          {value > 0 && (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground text-[11px] font-semibold tracking-normal normal-case underline"
              onClick={(e) => {
                e.preventDefault();
                set(0);
              }}
            >
              Remettre à 0
            </button>
          )}
        </span>
        <span className="mt-1 flex items-baseline gap-2">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={label}
            data-testid={testId}
            value={formatNumber(value)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, 9);
              set(digits ? Number(digits) : 0);
            }}
            className="tabular w-full min-w-0 bg-transparent text-[40px] leading-none font-extrabold tracking-[-0.03em] outline-none"
          />
          <span className="text-lg font-bold opacity-55">{currency}</span>
        </span>
      </label>
      <Numpad value={fresh ? 0 : value} onChange={set} />
    </div>
  );
}
