import type { PaymentMethod } from "./constants";

export type PaymentInput = {
  method: PaymentMethod;
  amount: number;
  /** Espèces uniquement : montant remis par la cliente. */
  amountReceived?: number | null;
  reference?: string | null;
};

export type SettledPayment = {
  method: PaymentMethod;
  amount: number;
  amountReceived: number | null;
  changeGiven: number;
  reference: string | null;
};

export class PaymentError extends Error {}

export function computeChange(total: number, received: number): number {
  return Math.max(0, received - total);
}

/**
 * Valide et normalise les paiements d'une vente.
 * Règle : la somme des montants affectés doit être exactement égale au total.
 * Pour les espèces, le montant remis peut dépasser le montant affecté (monnaie rendue).
 */
export function settlePayments(total: number, inputs: PaymentInput[]): SettledPayment[] {
  if (inputs.length === 0 && total > 0) throw new PaymentError("Aucun paiement saisi");
  const settled = inputs
    .filter((p) => p.amount > 0 || total === 0)
    .map((p) => {
      if (!Number.isInteger(p.amount) || p.amount < 0) throw new PaymentError("Montant de paiement invalide");
      let amountReceived: number | null = null;
      let changeGiven = 0;
      if (p.method === "CASH") {
        const received = p.amountReceived ?? p.amount;
        if (!Number.isInteger(received) || received < p.amount) {
          throw new PaymentError("Le montant reçu en espèces est insuffisant");
        }
        amountReceived = received;
        changeGiven = received - p.amount;
      }
      return {
        method: p.method,
        amount: p.amount,
        amountReceived,
        changeGiven,
        reference: p.reference?.trim() ? p.reference.trim() : null,
      };
    });
  const paid = settled.reduce((a, p) => a + p.amount, 0);
  if (paid !== total) {
    throw new PaymentError(
      paid < total
        ? `Paiement incomplet : il reste ${total - paid} à encaisser`
        : `Paiement supérieur au total de ${paid - total}`,
    );
  }
  const cashCount = settled.filter((p) => p.method === "CASH").length;
  if (cashCount > 1) throw new PaymentError("Un seul paiement en espèces par vente");
  return settled;
}

/** Part en espèces effectivement conservée dans la caisse. */
export function cashPortion(payments: Pick<SettledPayment, "method" | "amount">[]): number {
  return payments.filter((p) => p.method === "CASH").reduce((a, p) => a + p.amount, 0);
}
