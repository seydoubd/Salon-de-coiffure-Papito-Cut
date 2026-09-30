"use client";
import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";

/** Pavé numérique tactile (montants entiers). */
export function Numpad({
  value,
  onChange,
  max = 999_999_999,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  max?: number;
  className?: string;
}) {
  const press = (k: string) => {
    if (k === "back") return onChange(Math.floor(value / 10));
    if (k === "clear") return onChange(0);
    const next = Number(`${value}${k}`);
    if (next <= max) onChange(next);
  };
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0", "back"];
  return (
    <div className={cn("grid grid-cols-3 gap-2", className)}>
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => press(k)}
          onDoubleClick={k === "back" ? () => press("clear") : undefined}
          className="border-border bg-card active:bg-muted grid h-14 place-items-center rounded-[10px] border text-xl font-bold transition active:scale-95 sm:h-16"
          aria-label={k === "back" ? "Effacer" : k}
        >
          {k === "back" ? <Delete className="size-6" /> : k}
        </button>
      ))}
    </div>
  );
}
