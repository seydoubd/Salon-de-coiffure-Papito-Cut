import { z } from "zod";
import { optionalText, optionalYmd, phone, requiredText } from "./common";

export const customerSchema = z.object({
  firstName: requiredText("Prénom", 60),
  lastName: z.string().trim().max(60).default(""),
  phone,
  email: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v.toLowerCase() : null))
    .refine((v) => !v || z.email().safeParse(v).success, { error: "E-mail invalide" }),
  birthDate: optionalYmd,
  notes: optionalText(1000),
  marketingConsent: z.boolean().default(false),
});
export type CustomerInput = z.input<typeof customerSchema>;
