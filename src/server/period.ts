import "server-only";
import { PERIODS, previousRange, resolvePeriod, toYmd, type PeriodKey } from "@/lib/domain/dates";

export type SearchParams = Record<string, string | string[] | undefined>;

export function param(sp: SearchParams, key: string): string | undefined {
  const v = sp[key];
  return Array.isArray(v) ? v[0] : v;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Lit la période demandée dans l'URL (?period=&from=&to=). */
export function periodFromParams(sp: SearchParams, tz: string, fallback: PeriodKey = "today") {
  const raw = param(sp, "period");
  const period = (PERIODS as readonly string[]).includes(raw ?? "") ? (raw as PeriodKey) : fallback;
  const from = YMD.test(param(sp, "from") ?? "") ? param(sp, "from") : undefined;
  const to = YMD.test(param(sp, "to") ?? "") ? param(sp, "to") : undefined;
  const range = resolvePeriod(period, tz, { from, to });
  return {
    period,
    from,
    to,
    range,
    previous: previousRange(period, range, tz),
    fromYmd: toYmd(range.start, tz),
    toYmdExclusive: toYmd(range.end, tz),
  };
}
