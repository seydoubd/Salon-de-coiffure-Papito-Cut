import { allocateProportionally, applyRate, BPS } from "./money";

export type DiscountInput =
  | { type: "AMOUNT"; value: number }
  | { type: "PERCENT"; /** points de base */ value: number }
  | null;

export type CartLineInput = {
  unitPrice: number;
  quantity: number;
};

export type CartLineTotals = {
  lineSubtotal: number;
  discountAmount: number;
  lineTotal: number;
};

export type CartTotals = {
  subtotal: number;
  discountAmount: number;
  total: number;
  lines: CartLineTotals[];
};

export class CartError extends Error {}

/** Calcule le montant de la réduction, plafonné au sous-total. */
export function computeDiscount(subtotal: number, discount: DiscountInput): number {
  if (!discount || discount.value <= 0) return 0;
  if (discount.type === "PERCENT") {
    const bps = Math.min(discount.value, BPS);
    return Math.min(applyRate(subtotal, bps), subtotal);
  }
  return Math.min(Math.round(discount.value), subtotal);
}

/**
 * Calcule les totaux d'un panier. La réduction globale est répartie
 * proportionnellement sur chaque ligne, pour que le CA par coiffeur et les
 * commissions reflètent le prix réellement encaissé.
 */
export function computeCart(lines: CartLineInput[], discount: DiscountInput = null): CartTotals {
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) throw new CartError("Quantité invalide");
    if (!Number.isInteger(line.unitPrice) || line.unitPrice < 0) throw new CartError("Prix invalide");
  }
  const lineSubtotals = lines.map((l) => l.unitPrice * l.quantity);
  const subtotal = lineSubtotals.reduce((a, b) => a + b, 0);
  const discountAmount = computeDiscount(subtotal, discount);
  const allocations = allocateProportionally(discountAmount, lineSubtotals);
  return {
    subtotal,
    discountAmount,
    total: subtotal - discountAmount,
    lines: lineSubtotals.map((lineSubtotal, i) => ({
      lineSubtotal,
      discountAmount: allocations[i],
      lineTotal: lineSubtotal - allocations[i],
    })),
  };
}
