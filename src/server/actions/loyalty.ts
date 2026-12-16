"use server";
import type { z } from "zod";
import type { adjustLoyaltySchema, LoyaltySettingsInput, setReferrerSchema } from "@/lib/validators/loyalty";
import { adjustLoyalty, regenerateLoyaltyToken, updateLoyaltySettings } from "@/server/services/loyalty";
import { regenerateReferralCode, setReferrer } from "@/server/services/referral";
import { runAction } from "./run";

export async function adjustLoyaltyAction(input: z.input<typeof adjustLoyaltySchema>) {
  return runAction("loyalty.adjust", (ctx) => adjustLoyalty(ctx, input));
}

export async function regenerateLoyaltyLinkAction(customerId: string) {
  return runAction("loyalty.adjust", (ctx) => regenerateLoyaltyToken(ctx, customerId));
}

export async function saveLoyaltySettingsAction(input: LoyaltySettingsInput) {
  return runAction("settings.salon", (ctx) => updateLoyaltySettings(ctx, input));
}

/** « Parrainé par » : `customers.manage` ici ; après la 1re visite, le service exige en plus `loyalty.adjust` et un motif. */
export async function setReferrerAction(input: z.input<typeof setReferrerSchema>) {
  return runAction("customers.manage", (ctx) => setReferrer(ctx, input));
}

export async function regenerateReferralCodeAction(customerId: string) {
  return runAction("loyalty.adjust", (ctx) => regenerateReferralCode(ctx, customerId));
}
