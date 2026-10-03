import { z } from "zod";
import { optionalText, positiveMoney, requiredText, uuid } from "./common";

export const cardPlanSchema = z.object({
  name: requiredText("Nom", 80),
  description: optionalText(300),
  price: positiveMoney,
  sessions: z.coerce.number().int().min(1, { error: "Au moins 1 séance" }).max(100, { error: "100 séances maximum" }),
  /** Validité en jours ; null = sans limite. */
  validityDays: z.coerce.number().int().min(1).max(3650).nullable(),
  serviceIds: z.array(uuid).max(200),
  isActive: z.boolean(),
});
export type CardPlanInput = z.input<typeof cardPlanSchema>;

/** Correction manuelle des séances restantes d'une carte (patron ou gérant). */
export const adjustCardSessionsSchema = z.object({
  cardId: uuid,
  remainingSessions: z.coerce.number({ error: "Nombre invalide" }).int().min(0, { error: "Minimum 0" }).max(999),
  /** Motif facultatif : « Correction manuelle » par défaut. */
  reason: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => v || "Correction manuelle"),
});
export type AdjustCardSessionsInput = z.input<typeof adjustCardSessionsSchema>;
