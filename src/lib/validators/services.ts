import { z } from "zod";
import { money, optionalText, percent, requiredText, uuid } from "./common";

export const serviceSchema = z.object({
  name: requiredText("Nom", 80),
  categoryId: uuid.nullable(),
  price: money,
  durationMinutes: z.coerce.number().int().min(5, { error: "5 minutes minimum" }).max(720),
  /** null = utiliser le taux de l'employé */
  commissionPercent: percent.nullable(),
  description: optionalText(500),
  isActive: z.boolean(),
  /** Une vente payée de cette prestation donne un tampon de fidélité. */
  grantsStamp: z.boolean().default(false),
});
export type ServiceInput = z.input<typeof serviceSchema>;

export const categorySchema = z.object({
  name: requiredText("Nom", 40),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide")
    .optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});
