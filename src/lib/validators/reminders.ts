import { z } from "zod";
import { REMINDER_DELAY_MAX, REMINDER_DELAY_MIN, REMINDER_MESSAGE_MAX } from "@/lib/domain/reminders";

const message = z
  .string()
  .trim()
  .min(1, { error: "Le message ne peut pas être vide" })
  .max(REMINDER_MESSAGE_MAX, { error: `${REMINDER_MESSAGE_MAX} caractères maximum par message` });

export const reminderSettingsSchema = z.object({
  delayDays: z.coerce
    .number()
    .int()
    .min(REMINDER_DELAY_MIN, { error: `${REMINDER_DELAY_MIN} jours minimum` })
    .max(REMINDER_DELAY_MAX, { error: `${REMINDER_DELAY_MAX} jours maximum` }),
  messageCard: message,
  messageReward: message,
  messagePlain: message,
});
export type ReminderSettingsInput = z.input<typeof reminderSettingsSchema>;
