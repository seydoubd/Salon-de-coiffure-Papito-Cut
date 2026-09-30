import "server-only";
import { addDays, format } from "date-fns";
import { fr } from "date-fns/locale";
import { TZDate } from "@date-fns/tz";
import { eachDay, resolvePeriod, previousRange, type DateRange } from "@/lib/domain/dates";
import { getRevenueSeries, type Scope } from "./analytics";

/** Série quotidienne complète (jours sans vente = 0) pour les graphiques. */
export async function dailySeries(scope: Scope, range: DateRange) {
  const rows = await getRevenueSeries(scope, range, "day");
  const map = new Map(rows.map((r) => [r.bucket, r]));
  return eachDay(range, scope.tz).map((d) => {
    const date = new TZDate(`${d}T12:00:00`, scope.tz);
    return {
      label: format(date, "d MMM", { locale: fr }),
      fullLabel: format(date, "EEEE d MMMM", { locale: fr }),
      value: map.get(d)?.revenue ?? 0,
      count: map.get(d)?.count ?? 0,
    };
  });
}

export async function monthlySeries(scope: Scope, range: DateRange) {
  const rows = await getRevenueSeries(scope, range, "month");
  return rows.map((r) => {
    const date = new TZDate(`${r.bucket}-15T12:00:00`, scope.tz);
    return {
      label: format(date, "MMM", { locale: fr }),
      fullLabel: format(date, "MMMM yyyy", { locale: fr }),
      value: r.revenue,
      count: r.count,
    };
  });
}

export function last30Days(tz: string): DateRange {
  const today = resolvePeriod("today", tz);
  return { start: addDays(today.start, -29), end: today.end };
}

export function comparisonRanges(tz: string) {
  return (["today", "week", "month"] as const).map((p) => {
    const range = resolvePeriod(p, tz);
    return { period: p, range, previous: previousRange(p, range, tz) };
  });
}
