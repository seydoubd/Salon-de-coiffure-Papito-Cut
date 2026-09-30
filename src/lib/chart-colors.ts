import type { PaymentMethod } from "./domain/constants";

/** Couleur fixe par moyen de paiement (la couleur suit l'entité, jamais son rang). */
export const PAYMENT_COLORS: Record<PaymentMethod, string> = {
  ORANGE_MONEY: "var(--chart-1)",
  WAVE: "var(--chart-2)",
  CASH: "var(--chart-3)",
  CARD: "var(--chart-5)",
};
