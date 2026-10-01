"use server";
import { cancelSale, correctSale, createSale, refundSale, type CreateSaleInput } from "@/server/services/sales";
import { createSaleOnce } from "@/server/services/offline";
import { runAction } from "./run";

/** `opId` (généré par la caisse) rend l'encaissement sûr en cas de réponse perdue. */
export async function createSaleAction(input: CreateSaleInput, opId?: string) {
  return runAction("pos.use", (ctx) => (opId ? createSaleOnce(ctx, opId, input) : createSale(ctx, input)));
}

export async function cancelSaleAction(input: { saleId: string; reason: string }) {
  return runAction("sales.cancel", (ctx) => cancelSale(ctx, input));
}

export async function refundSaleAction(input: {
  saleId: string;
  amount: number;
  method: "CASH" | "WAVE" | "ORANGE_MONEY" | "CARD";
  reason: string;
}) {
  return runAction("sales.refund", (ctx) => refundSale(ctx, input));
}

export async function correctSaleAction(input: {
  saleId: string;
  customerId?: string | null;
  items?: { saleItemId: string; employeeId: string | null }[];
  reason: string;
}) {
  return runAction("sales.correct", (ctx) => correctSale(ctx, input));
}
