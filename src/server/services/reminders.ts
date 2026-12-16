import { and, eq, isNull, sql } from "drizzle-orm";
import { reminderSettingsSchema, type ReminderSettingsInput } from "@/lib/validators/reminders";
import { customers, salons } from "@/server/db/schema";
import { audit } from "./audit";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";

/** Réglages (propriétaire), fusionnés sans toucher aux autres réglages du salon. */
export async function updateReminderSettings(ctx: ServiceContext, raw: ReminderSettingsInput) {
  const reminders = reminderSettingsSchema.parse(raw);
  await ctx.db
    .update(salons)
    .set({ settings: sql`${salons.settings} || ${JSON.stringify({ reminders })}::jsonb` })
    .where(eq(salons.id, ctx.salonId));
  await audit(ctx, "reminders.settings", "salon", ctx.salonId, { delayDays: reminders.delayDays });
  return reminders;
}

/** Note qu'un client a été relancé : il sort de la liste jusqu'au lendemain. */
export async function markReminded(ctx: ServiceContext, customerId: string, opts: EffectiveAt = {}) {
  const [row] = await ctx.db
    .update(customers)
    .set({ lastRemindedAt: opts.at ?? new Date() })
    .where(and(eq(customers.id, customerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)))
    .returning({ id: customers.id });
  if (!row) throw new DomainError("Client introuvable.");
}
