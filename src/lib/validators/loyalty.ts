import { z } from "zod";
import { REFERRAL_CODE_RE } from "@/lib/domain/referral";
import { requiredText, uuid } from "./common";

export const loyaltySettingsSchema = z.object({
  enabled: z.boolean(),
  stampsForReward: z.coerce
    .number()
    .int()
    .min(2, { error: "2 tampons minimum" })
    .max(50, { error: "50 tampons maximum" }),
  rewardCap: z.coerce.number().int().min(1, { error: "Le plafond doit être d'au moins 1 FCFA" }).max(1_000_000),
  referralEnabled: z.boolean().default(true),
});
export type LoyaltySettingsInput = z.input<typeof loyaltySettingsSchema>;

export const adjustLoyaltySchema = z.object({
  customerId: uuid,
  delta: z
    .number()
    .int()
    .min(-100)
    .max(100)
    .refine((v) => v !== 0, { error: "Indiquez un nombre de tampons" }),
  note: z.string().trim().min(3, { error: "Indiquez le motif" }).max(200),
});

export const joinLoyaltySchema = z.object({
  salonId: uuid,
  firstName: requiredText("Prénom", 60),
  phone: z.string().trim().min(1, { error: "Numéro requis" }).max(30),
  consent: z.boolean().default(false),
  /** Champ piège invisible : rempli uniquement par les robots. */
  website: z.string().max(200).optional(),
  /** Code du parrain (lien de parrainage). Un code illisible est ignoré, jamais bloquant. */
  referralCode: z.string().trim().toLowerCase().regex(REFERRAL_CODE_RE).optional().catch(undefined),
});

/** « Parrainé par » : `referrerId` nul retire le parrain. Le motif devient obligatoire après la 1re visite. */
export const setReferrerSchema = z.object({
  customerId: uuid,
  referrerId: uuid.nullable(),
  note: z.string().trim().max(200).optional(),
});
