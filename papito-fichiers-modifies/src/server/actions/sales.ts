"use server";
import {
  cancelSale,
  correctSale,
  createSale,
  refundSale,
  settleSaleDue,
  type CreateSaleInput,
} from "@/server/services/sales";
import { runAction } from "./run";

export async function createSaleAction(input: CreateSaleInput) {
  return runAction("pos.use", (ctx) => createSale(ctx, input));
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

export async function settleSaleDueAction(input: {
  saleId: string;
  method: "CASH" | "WAVE" | "ORANGE_MONEY" | "CARD";
  amount: number;
  amountReceived?: number | null;
  reference?: string | null;
}) {
  return runAction("pos.use", (ctx) => settleSaleDue(ctx, input));
}
