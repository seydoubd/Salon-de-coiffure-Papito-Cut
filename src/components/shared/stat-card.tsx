import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export function variation(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

export function Trend({
  current,
  previous,
  invert = false,
  label,
}: {
  current: number;
  previous: number;
  invert?: boolean;
  label?: string;
}) {
  const v = variation(current, previous);
  const good = v === null ? current > 0 : invert ? v < 0 : v > 0;
  const Icon = v === 0 ? Minus : (v ?? 1) > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-bold",
        v === 0 ? "text-muted-foreground" : good ? "text-success" : "text-destructive",
      )}
    >
      <Icon className="size-3.5" />
      {v === null ? "nouveau" : `${v > 0 ? "+" : ""}${v} %`}
      {label && <span className="text-muted-foreground ml-1 font-medium">{label}</span>}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-asym border-border bg-card border p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="kicker-muted">{label}</span>
        {icon && <span className="text-faint [&_svg]:size-[18px]">{icon}</span>}
      </div>
      <div className="mt-3 text-[26px] leading-none">{value}</div>
      {hint && <div className="mt-2.5">{hint}</div>}
    </div>
  );
}
