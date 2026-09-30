/**
 * Forfaits prépayés (ex. « 6 coiffures payées 20 000 FCFA d'avance »).
 * La carte remise à la cliente est gratuite : c'est le forfait qui est payé.
 *
 * Règles :
 * - le paiement du forfait est une vente normale : son prix entre dans le CA le jour de l'achat ;
 * - chaque séance utilisée apparaît comme une ligne de prestation à 0 FCFA rattachée à la carte ;
 * - la commission du coiffeur sur une séance est calculée sur la valeur de la séance
 *   (prix payé ÷ nombre de séances) ;
 * - l'annulation d'une vente recrédite les séances utilisées, et annule la carte vendue
 *   si aucune séance n'a encore été consommée.
 */

/** Catégorie affichée dans les rapports pour les ventes de cartes. */
export const CARD_CATEGORY_NAME = "Forfaits prépayés";

export type CardSnapshot = {
  customerId: string;
  status: "ACTIVE" | "CANCELLED";
  remainingSessions: number;
  totalSessions: number;
  pricePaid: number;
  /** Prestations autorisées ; vide = toutes. */
  serviceIds: string[];
  expiresAt: Date | null;
};

export type CardState = "ACTIVE" | "USED_UP" | "EXPIRED" | "CANCELLED";

export const CARD_STATE_LABELS: Record<CardState, string> = {
  ACTIVE: "Actif",
  USED_UP: "Épuisé",
  EXPIRED: "Expiré",
  CANCELLED: "Annulé",
};

export class CardError extends Error {}

/** Valeur d'une séance, arrondie au franc. */
export function sessionValue(pricePaid: number, totalSessions: number): number {
  if (totalSessions <= 0) return 0;
  return Math.round(pricePaid / totalSessions);
}

/** Date d'expiration à partir de la date d'achat ; null si la formule est sans limite. */
export function computeExpiry(purchasedAt: Date, validityDays: number | null): Date | null {
  if (!validityDays || validityDays <= 0) return null;
  return new Date(purchasedAt.getTime() + validityDays * 24 * 3600 * 1000);
}

export function cardState(
  card: Pick<CardSnapshot, "status" | "remainingSessions" | "expiresAt">,
  now: Date = new Date(),
): CardState {
  if (card.status === "CANCELLED") return "CANCELLED";
  if (card.remainingSessions <= 0) return "USED_UP";
  if (card.expiresAt && card.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return "ACTIVE";
}

export function isServiceEligible(card: Pick<CardSnapshot, "serviceIds">, serviceId: string): boolean {
  return card.serviceIds.length === 0 || card.serviceIds.includes(serviceId);
}

/**
 * Vérifie qu'une carte peut régler `sessions` séances de la prestation donnée
 * pour la cliente de la vente. Lève une CardError explicite sinon.
 */
export function assertRedeemable(
  card: CardSnapshot,
  req: { customerId: string | null; serviceId: string; sessions: number; now?: Date },
): void {
  if (!req.customerId || req.customerId !== card.customerId) {
    throw new CardError("Ce forfait n'appartient pas à la cliente de la vente.");
  }
  const state = cardState(card, req.now);
  if (state === "CANCELLED") throw new CardError("Ce forfait a été annulé.");
  if (state === "EXPIRED") throw new CardError("Ce forfait a expiré.");
  if (state === "USED_UP") throw new CardError("Ce forfait n'a plus de séance disponible.");
  if (!isServiceEligible(card, req.serviceId))
    throw new CardError("Cette prestation n'est pas incluse dans le forfait.");
  if (req.sessions > card.remainingSessions) {
    throw new CardError(`Il ne reste que ${card.remainingSessions} séance(s) sur ce forfait.`);
  }
}

/**
 * Additionne les séances demandées par carte sur tout le panier, pour refuser
 * un panier qui consommerait plus de séances que disponible.
 */
export function sessionsByCard(
  lines: Array<{ customerCardId?: string | null; quantity: number }>,
): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) if (l.customerCardId) m.set(l.customerCardId, (m.get(l.customerCardId) ?? 0) + l.quantity);
  return m;
}
