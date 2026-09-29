import { TZDate } from "@date-fns/tz";
import { format as dfFormat, formatDistanceToNowStrict } from "date-fns";
import { fr } from "date-fns/locale";

const numberFormatter = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });

/** 35000 → "35 000 FCFA" (espaces classiques pour un rendu stable). */
export function formatMoney(amount: number, currency = "FCFA"): string {
  return `${formatNumber(amount)} ${currency}`;
}

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.round(value)).replace(/ | /g, " ");
}

/** Version courte pour les tuiles : "30 000 F". */
export function formatMoneyShort(amount: number): string {
  return `${formatNumber(amount)} F`;
}

export function formatPercentBps(bps: number): string {
  const v = bps / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(1)} %`;
}

export function formatDate(date: Date | string, pattern: string, tz?: string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const zoned = tz ? new TZDate(d.getTime(), tz) : d;
  return dfFormat(zoned, pattern, { locale: fr });
}

export function formatRelative(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return formatDistanceToNowStrict(d, { locale: fr, addSuffix: true });
}

export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 9) return digits.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, "$1 $2 $3 $4");
  return phone;
}

export function fullName(p: { firstName: string; lastName?: string | null }): string {
  return [p.firstName, p.lastName].filter(Boolean).join(" ");
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
}

export function formatSaleNumber(n: number): string {
  return `V-${String(n).padStart(5, "0")}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
