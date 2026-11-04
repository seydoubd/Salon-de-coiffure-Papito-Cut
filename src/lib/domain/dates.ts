import { TZDate } from "@date-fns/tz";
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  endOfDay,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
} from "date-fns";

export const PERIODS = ["today", "yesterday", "week", "month", "year", "custom"] as const;
export type PeriodKey = (typeof PERIODS)[number];
export const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: "Aujourd'hui",
  yesterday: "Hier",
  week: "Cette semaine",
  month: "Ce mois",
  year: "Cette année",
  custom: "Personnalisée",
};

/** Intervalle semi-ouvert [start, end[ en instants absolus. */
export type DateRange = { start: Date; end: Date };

export function nowInTz(tz: string, now: Date = new Date()): TZDate {
  return new TZDate(now.getTime(), tz);
}

/** Convertit une date calendaire "yyyy-MM-dd" en début de journée dans le fuseau du salon. */
export function dayStart(ymd: string, tz: string): TZDate {
  const [y, m, d] = ymd.split("-").map(Number);
  return new TZDate(y, m - 1, d, 0, 0, 0, tz);
}

export function toYmd(date: Date, tz: string): string {
  return format(new TZDate(date.getTime(), tz), "yyyy-MM-dd");
}

const plain = (r: DateRange): DateRange => ({ start: new Date(r.start.getTime()), end: new Date(r.end.getTime()) });

export function resolvePeriod(
  period: PeriodKey,
  tz: string,
  opts: { from?: string; to?: string; now?: Date } = {},
): DateRange {
  return plain(resolvePeriodTz(period, tz, opts));
}

function resolvePeriodTz(period: PeriodKey, tz: string, opts: { from?: string; to?: string; now?: Date }): DateRange {
  const now = nowInTz(tz, opts.now);
  const today = startOfDay(now);
  switch (period) {
    case "today":
      return { start: today, end: addDays(today, 1) };
    case "yesterday":
      return { start: subDays(today, 1), end: today };
    case "week": {
      const s = startOfWeek(today, { weekStartsOn: 1 });
      return { start: s, end: addWeeks(s, 1) };
    }
    case "month": {
      const s = startOfMonth(today);
      return { start: s, end: addMonths(s, 1) };
    }
    case "year": {
      const s = startOfYear(today);
      return { start: s, end: addYears(s, 1) };
    }
    case "custom": {
      const from = opts.from ? dayStart(opts.from, tz) : today;
      const to = opts.to ? dayStart(opts.to, tz) : from;
      const [a, b] = from <= to ? [from, to] : [to, from];
      return { start: a, end: addDays(b, 1) };
    }
  }
}

/** Période précédente de même nature (hier, semaine précédente, mois précédent…). */
export function previousRange(period: PeriodKey, range: DateRange, tz: string): DateRange {
  return plain(previousRangeTz(period, range, tz));
}

function previousRangeTz(period: PeriodKey, range: DateRange, tz: string): DateRange {
  const start = new TZDate(range.start.getTime(), tz);
  switch (period) {
    case "today":
    case "yesterday":
      return { start: subDays(start, 1), end: start };
    case "week":
      return { start: addWeeks(start, -1), end: start };
    case "month":
      return { start: addMonths(start, -1), end: start };
    case "year":
      return { start: addYears(start, -1), end: start };
    case "custom": {
      const days = differenceInCalendarDays(range.end, range.start);
      return { start: subDays(start, days), end: start };
    }
  }
}

/** Liste des jours (yyyy-MM-dd) couverts par l'intervalle. */
export function eachDay(range: DateRange, tz: string): string[] {
  const days: string[] = [];
  let cursor = startOfDay(new TZDate(range.start.getTime(), tz));
  while (cursor < range.end) {
    days.push(format(cursor, "yyyy-MM-dd"));
    cursor = addDays(cursor, 1);
  }
  return days;
}

/** Journée calendaire "yyyy-MM-dd" dans le fuseau du salon. */
export function dayRange(ymd: string, tz: string): DateRange {
  const s = dayStart(ymd, tz);
  return plain({ start: s, end: addDays(s, 1) });
}

/** Semaine (lundi → dimanche) contenant la date donnée. */
export function weekRange(ymd: string, tz: string): DateRange {
  const s = startOfWeek(dayStart(ymd, tz), { weekStartsOn: 1 });
  return plain({ start: s, end: addDays(s, 7) });
}

/** Nombre de jours en arrière autorisés pour enregistrer une vente oubliée. */
export const BACKDATE_MAX_DAYS = 7;

/**
 * Date d'effet d'une vente saisie en retard : le jour choisi, à la même heure qu'à la saisie.
 * Sans date (ou avec la date du jour) : l'instant de la saisie. Lève une erreur (message affichable)
 * pour une date future ou trop ancienne.
 */
export function backdatedAt(saleDate: string | null | undefined, tz: string, base: Date = new Date()): Date {
  if (!saleDate) return base;
  const today = toYmd(base, tz);
  if (saleDate === today) return base;
  if (saleDate > today) throw new RangeError("La date de la vente ne peut pas être dans le futur.");
  if (saleDate < shiftYmd(today, -BACKDATE_MAX_DAYS)) {
    throw new RangeError(`Une vente oubliée s'enregistre au plus ${BACKDATE_MAX_DAYS} jours en arrière.`);
  }
  const timeOfDay = base.getTime() - dayStart(today, tz).getTime();
  return new Date(dayStart(saleDate, tz).getTime() + timeOfDay);
}

/** Décale une date calendaire de n jours. */
export function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return format(addDays(new Date(y, m - 1, d), days), "yyyy-MM-dd");
}

/** Clé du jour de la semaine (mon…sun) d'une date calendaire, pour les horaires d'ouverture. */
export function weekdayKey(ymd: string): "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun" {
  const [y, m, d] = ymd.split("-").map(Number);
  return (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[new Date(y, m - 1, d).getDay()];
}

export { endOfDay };

/** Les N derniers mois calendaires (mois courant inclus) : intervalle et clés "yyyy-MM". */
export function lastMonths(count: number, tz: string, now?: Date): { range: DateRange; months: string[] } {
  const current = startOfMonth(startOfDay(nowInTz(tz, now)));
  const first = addMonths(current, -(count - 1));
  const months = Array.from({ length: count }, (_, i) => format(addMonths(first, i), "yyyy-MM"));
  return { range: plain({ start: first, end: addMonths(current, 1) }), months };
}

export const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const WEEKDAY_LABELS: Record<(typeof WEEKDAY_KEYS)[number], string> = {
  mon: "Lundi",
  tue: "Mardi",
  wed: "Mercredi",
  thu: "Jeudi",
  fri: "Vendredi",
  sat: "Samedi",
  sun: "Dimanche",
};
