import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { dayStart, shiftYmd, toYmd } from "@/lib/domain/dates";
import { loyaltyProgress } from "@/lib/domain/loyalty";
import { daysAbsent, reminderSettings, type ReminderSettings } from "@/lib/domain/reminders";
import { db, type Executor } from "@/server/db";
import { appointments, customers, loyaltyEntries, salons } from "@/server/db/schema";
import { getLoyaltySettings } from "./loyalty";

export const REMINDERS_LIMIT = 200;

export async function getReminderSettings(salonId: string, x: Executor = db): Promise<ReminderSettings> {
  const [row] = await x.select({ settings: salons.settings }).from(salons).where(eq(salons.id, salonId));
  return reminderSettings(row?.settings.reminders);
}

/** Clients absents à relancer aujourd'hui (jour calendaire du salon). */
export async function listRemindable(salonId: string, now: Date = new Date()) {
  const [salon] = await db
    .select({ settings: salons.settings, timezone: salons.timezone })
    .from(salons)
    .where(eq(salons.id, salonId));
  const tz = salon.timezone;
  const settings = reminderSettings(salon.settings.reminders);
  const today = toYmd(now, tz);
  const todayStart = new Date(dayStart(today, tz).getTime());
  // Au moins N jours d'absence : dernière visite avant le lendemain du jour « aujourd'hui - N ».
  const visitedBefore = new Date(dayStart(shiftYmd(today, 1 - settings.delayDays), tz).getTime());

  const where = and(
    eq(customers.salonId, salonId),
    isNull(customers.deletedAt),
    sql`${customers.phone} ~ '[0-9]'`,
    lt(customers.lastVisitAt, visitedBefore),
    or(isNull(customers.lastRemindedAt), lt(customers.lastRemindedAt, todayStart)),
    notExists(
      db
        .select({ one: sql`1` })
        .from(appointments)
        .where(
          and(
            eq(appointments.salonId, salonId),
            eq(appointments.customerId, customers.id),
            inArray(appointments.status, ["SCHEDULED", "CONFIRMED"]),
            gte(appointments.startsAt, todayStart),
          ),
        ),
    ),
  );
  const remindedSinceVisit = and(
    isNotNull(customers.lastRemindedAt),
    gte(customers.lastRemindedAt, customers.lastVisitAt),
  );

  const [rows, [count], loyalty] = await Promise.all([
    db
      .select({
        id: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
        marketingConsent: customers.marketingConsent,
        loyaltyToken: customers.loyaltyToken,
        lastVisitAt: customers.lastVisitAt,
        lastRemindedAt: customers.lastRemindedAt,
      })
      .from(customers)
      .where(where)
      .orderBy(
        sql`coalesce(${remindedSinceVisit}, false)`,
        desc(customers.lastVisitAt),
        asc(customers.firstName),
        asc(customers.id),
      )
      .limit(REMINDERS_LIMIT),
    db
      .select({ total: sql`count(*)`.mapWith(Number) })
      .from(customers)
      .where(where),
    getLoyaltySettings(salonId),
  ]);

  const balances = new Map<string, number>();
  if (loyalty.enabled && rows.length > 0) {
    const sums = await db
      .select({ id: loyaltyEntries.customerId, total: sql`sum(${loyaltyEntries.delta})`.mapWith(Number) })
      .from(loyaltyEntries)
      .where(
        and(
          eq(loyaltyEntries.salonId, salonId),
          inArray(
            loyaltyEntries.customerId,
            rows.map((r) => r.id),
          ),
        ),
      )
      .groupBy(loyaltyEntries.customerId);
    for (const s of sums) balances.set(s.id, s.total);
  }

  return {
    total: count.total,
    settings,
    loyalty,
    rows: rows.map(({ lastRemindedAt, lastVisitAt, ...r }) => ({
      ...r,
      // La condition SQL garantit une dernière visite.
      lastVisitAt: lastVisitAt!,
      remindedAt: lastRemindedAt && lastRemindedAt >= lastVisitAt! ? lastRemindedAt : null,
      days: daysAbsent(lastVisitAt!, tz, now),
      progress: loyaltyProgress(balances.get(r.id) ?? 0, loyalty.stampsForReward),
    })),
  };
}
