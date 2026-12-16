"use server";
import {
  cancelSale,
  correctSale,
  createSale,
  refundSale,
  settleSaleDue,
  type CreateSaleInput,
} from "@/server/services/sales";
import { verifyPin } from "@/server/services/approval";
import { createSaleOnce } from "@/server/services/offline";
import { runAction } from "./run";

/** `opId` (généré par la caisse) rend l'encaissement sûr en cas de réponse perdue. */
export async function createSaleAction(input: CreateSaleInput, opId?: string) {
  return runAction("pos.use", (ctx) => (opId ? createSaleOnce(ctx, opId, input) : createSale(ctx, input)));
}

/** Un caissier annule ou rembourse avec le code PIN d'un responsable (vérifié dans le service). */
export async function cancelSaleAction(input: { saleId: string; reason: string; approvalPin?: string | null }) {
  return runAction("pos.use", (ctx) => cancelSale(ctx, input));
}

export async function refundSaleAction(input: {
  saleId: string;
  amount: number;
  method: "CASH" | "WAVE" | "ORANGE_MONEY" | "CARD";
  reason: string;
  approvalPin?: string | null;
}) {
  return runAction("pos.use", (ctx) => refundSale(ctx, input));
}

/** Vérifie le code PIN d'un responsable avant d'appliquer une réduction ou un prix modifié dans le panier. */
export async function checkApprovalPinAction(pin: string) {
  return runAction(
    "pos.use",
    async (ctx) => {
      const a = await verifyPin(ctx, pin);
      return { name: a.name };
    },
    { revalidate: [] },
  );
}

export async function correctSaleAction(input: {
  saleId: string;
  customerId?: string | null;
  items?: { saleItemId: string; employeeId: string | null }[];
  reason: string;
}) {
  return runAction("sales.correct", (ctx) => correctSale(ctx, input));
}

/** Encaisse tout ou partie du reste à payer d'une vente « payer plus tard ». */
export async function settleSaleDueAction(input: {
  saleId: string;
  method: "CASH" | "WAVE" | "ORANGE_MONEY" | "CARD";
  amount: number;
  amountReceived?: number | null;
  reference?: string | null;
}) {
  return runAction("pos.use", (ctx) => settleSaleDue(ctx, input));
}
