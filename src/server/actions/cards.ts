"use server";
import type { AdjustCardSessionsInput, CardPlanInput } from "@/lib/validators/cards";
import { adjustCardSessions, archiveCardPlan, saveCardPlan } from "@/server/services/cards";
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

export async function adjustCardSessionsAction(input: AdjustCardSessionsInput) {
  return runAction("sales.correct", async (ctx) => {
    await adjustCardSessions(ctx, input);
    return null;
  });
}
