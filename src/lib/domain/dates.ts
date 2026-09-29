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

function resolvePeriodTz(
  period: PeriodKey,
  tz: string,
  opts: { from?: string; to?: string; now?: Date },
): DateRange {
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

export { endOfDay };
