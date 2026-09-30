"use server";
import { addCashMovement, closeRegister, correctOpeningFloat, openRegister } from "@/server/services/cash";
import { runAction } from "./run";

export async function openRegisterAction(input: { openingFloat: number }) {
  return runAction("cash.operate", async (ctx) => {
    await openRegister(ctx, input);
    return null;
  });
}

export async function cashMovementAction(input: { type: "IN" | "OUT"; amount: number; description: string }) {
  return runAction("cash.operate", async (ctx) => {
    await addCashMovement(ctx, input);
    return null;
  });
}

export async function closeRegisterAction(input: { countedAmount: number; note: string | null }) {
  return runAction("cash.operate", async (ctx) => {
    const row = await closeRegister(ctx, input);
    return { id: row.id, variance: row.variance ?? 0 };
  });
}

export async function correctOpeningFloatAction(input: { openingFloat: number }) {
  return runAction("cash.history", async (ctx) => {
    await correctOpeningFloat(ctx, input);
    return null;
  });
}
