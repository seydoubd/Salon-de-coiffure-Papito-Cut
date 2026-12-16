"use server";
import type { ReminderSettingsInput } from "@/lib/validators/reminders";
import { markReminded, updateReminderSettings } from "@/server/services/reminders";
import { runAction } from "./run";

export async function markRemindedAction(customerId: string) {
  return runAction("customers.manage", (ctx) => markReminded(ctx, customerId));
}

export async function saveReminderSettingsAction(input: ReminderSettingsInput) {
  return runAction("settings.salon", (ctx) => updateReminderSettings(ctx, input));
}
