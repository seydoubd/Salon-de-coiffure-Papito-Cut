import { z } from "zod";
import { APPOINTMENT_STATUSES } from "@/lib/domain/constants";
import { optionalText, uuid, ymd } from "./common";

export const appointmentSchema = z.object({
  customerId: uuid,
  serviceId: uuid,
  employeeId: uuid,
  date: ymd,
  time: z.string().regex(/^\d{2}:\d{2}$/, { error: "Heure invalide" }),
  durationMinutes: z.coerce.number().int().min(5).max(720),
  status: z.enum(APPOINTMENT_STATUSES).default("SCHEDULED"),
  notes: optionalText(500),
  /** Rendez-vous chez le client. */
  atHome: z.boolean().default(false),
  address: optionalText(200),
});
export type AppointmentInput = z.input<typeof appointmentSchema>;

export const appointmentStatusSchema = z.object({
  id: uuid,
  status: z.enum(APPOINTMENT_STATUSES),
});
