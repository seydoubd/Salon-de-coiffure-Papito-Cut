"use server";
import type { z } from "zod";
import type { adjustLoyaltySchema, LoyaltySettingsInput } from "@/lib/validators/loyalty";
import { adjustLoyalty, regenerateLoyaltyToken, updateLoyaltySettings } from "@/server/services/loyalty";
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
