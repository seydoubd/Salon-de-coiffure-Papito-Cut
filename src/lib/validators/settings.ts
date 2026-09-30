import { z } from "zod";
import { ROLES } from "@/lib/domain/constants";
import { optionalText, phone, requiredText, uuid } from "./common";

const dayHours = z.object({
  open: z.string().regex(/^\d{2}:\d{2}$/),
  close: z.string().regex(/^\d{2}:\d{2}$/),
  closed: z.boolean(),
});

export const salonSettingsSchema = z.object({
  name: requiredText("Nom du salon", 80),
  address: optionalText(200),
  phone,
  email: optionalText(120),
  currency: requiredText("Devise", 10),
  timezone: requiredText("Fuseau horaire", 60).refine(
    (tz) => {
      try {
        new Intl.DateTimeFormat("fr", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    },
    { error: "Fuseau horaire inconnu" },
  ),
  receiptFooter: z.string().trim().max(200).default(""),
  receiptWidth: z.coerce
    .number()
    .pipe(z.union([z.literal(58), z.literal(80)]))
    .default(80),
  homeTravelFee: z.coerce.number().int().min(0).max(1_000_000).default(0),
  varianceNoteRequiredFor: z.array(z.enum(ROLES)),
  openingHours: z.object({
    mon: dayHours,
    tue: dayHours,
    wed: dayHours,
    thu: dayHours,
    fri: dayHours,
    sat: dayHours,
    sun: dayHours,
  }),
});
export type SalonSettingsInput = z.input<typeof salonSettingsSchema>;

export const password = z
  .string()
  .min(8, { error: "8 caractères minimum" })
  .max(128, { error: "128 caractères maximum" });

export const userCreateSchema = z.object({
  fullName: requiredText("Nom", 80),
  email: z.email({ error: "E-mail invalide" }).transform((v) => v.toLowerCase().trim()),
  role: z.enum(ROLES),
  employeeId: uuid.nullable(),
  password,
});

export const userUpdateSchema = z.object({
  id: uuid,
  fullName: requiredText("Nom", 80),
  role: z.enum(ROLES),
  employeeId: uuid.nullable(),
  isActive: z.boolean(),
});

export const resetPasswordSchema = z.object({ id: uuid, password });

export const loginSchema = z.object({
  email: z.email({ error: "E-mail invalide" }).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1, { error: "Mot de passe requis" }),
});

export const setupSchema = z.object({
  salonName: requiredText("Nom du salon", 80),
  salonPhone: phone,
  salonAddress: optionalText(200),
  fullName: requiredText("Votre nom", 80),
  email: z.email({ error: "E-mail invalide" }).transform((v) => v.toLowerCase().trim()),
  password,
});
