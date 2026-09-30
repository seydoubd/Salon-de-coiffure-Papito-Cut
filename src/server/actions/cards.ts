"use server";
import type { CardPlanInput } from "@/lib/validators/cards";
import { archiveCardPlan, saveCardPlan } from "@/server/services/cards";
import { runAction } from "./run";

export async function saveCardPlanAction(input: CardPlanInput, id?: string) {
  return runAction("services.manage", async (ctx) => {
    const row = await saveCardPlan(ctx, input, id);
    return { id: row.id };
  });
}

export async function archiveCardPlanAction(id: string) {
  return runAction("services.manage", async (ctx) => {
    await archiveCardPlan(ctx, id);
    return null;
  });
}
