import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Montant avec devise atténuée, dans le style SIYA : « 35 000 FCFA ». */
export function Money({
  amount,
  currency = "FCFA",
  className,
  currencyClassName,
}: {
  amount: number;
  currency?: string;
  className?: string;
  currencyClassName?: string;
}) {
  return (
    <span className={cn("tabular whitespace-nowrap font-extrabold tracking-[-0.01em]", className)}>
      {amount < 0 ? "−" : ""}
      {formatNumber(Math.abs(amount))}
      <span className={cn("ml-1 text-[0.72em] font-semibold opacity-55", currencyClassName)}>{currency}</span>
    </span>
  );
}
