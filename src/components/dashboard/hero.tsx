import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type HeroKpi = { label: string; value: React.ReactNode; accent?: boolean };

/** Bloc héros encre (style SIYA) : grand chiffre + indicateurs. */
export function Hero({
  kicker,
  amount,
  currency,
  sub,
  cornerLabel,
  kpis,
  className,
}: {
  kicker: string;
  amount: number;
  currency: string;
  sub?: React.ReactNode;
  cornerLabel?: string;
  kpis: HeroKpi[];
  className?: string;
}) {
  return (
    <section className={cn("relative overflow-hidden rounded-asym bg-primary px-6 pb-7 pt-6 text-primary-foreground sm:px-8 sm:pt-8", className)}>
      {cornerLabel && (
        <div className="pointer-events-none absolute -right-10 top-24 hidden w-44 rotate-90 text-[9px] font-bold uppercase tracking-[0.3em] text-brand sm:block">
          {cornerLabel}
        </div>
      )}
      <div className="sm:pr-10">
        <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">{kicker}</div>
        <div className="mt-3 flex items-baseline gap-2">
          <span className="tabular text-[46px] font-extrabold leading-[0.95] tracking-[-0.04em] sm:text-[60px]">
            {formatNumber(amount)}
          </span>
          <span className="text-lg font-bold text-white/55 sm:text-[22px]">{currency}</span>
        </div>
        {sub && <div className="mt-3 text-[13px] text-white/65">{sub}</div>}
        <div className="my-5 h-px bg-white/15" />
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 xl:grid-cols-5">
          {kpis.map((k) => (
            <div key={k.label} className="min-w-0">
              <div className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/55">{k.label}</div>
              <div className={cn("tabular mt-1 truncate text-lg font-extrabold tracking-[-0.02em]", k.accent && "text-[#ff8a4c]")}>
                {k.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
