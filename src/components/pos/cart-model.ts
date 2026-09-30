/**
 * Modèle du panier de caisse, sans dépendance React : utilisable côté serveur
 * (pré-remplissage depuis un rendez-vous ou un ticket de file d'attente) comme côté client.
 */
export type PosService = {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  categoryId: string | null;
};
/** Article vendu en boutique (produit de coiffure, boisson…), décompté du stock. */
export type PosProduct = {
  id: string;
  name: string;
  price: number;
  stock: number;
  categoryId: string | null;
  categoryColor: string | null;
  /** Le vendeur touche une commission : son nom est proposé sur la ligne. */
  commissionable: boolean;
};
export type PosEmployee = { id: string; firstName: string; lastName: string; color: string };
export type PosCustomer = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  lastVisitAt: string | Date | null;
};

export type PosCardPlan = {
  id: string;
  name: string;
  price: number;
  sessions: number;
  validityDays: number | null;
  serviceIds: string[];
};

/**
 * Ligne de panier :
 * - SERVICE : prestation (réglée normalement, ou avec une carte si customerCardId est renseigné → prix 0) ;
 * - CARD : vente d'une carte d'abonnement ;
 * - PRODUCT : article de la boutique (coiffeur facultatif).
 */
export type CartLine = {
  key: string;
  kind: "SERVICE" | "CARD" | "PRODUCT";
  serviceId: string | null;
  cardPlanId: string | null;
  productId?: string | null;
  /** Produit : stock disponible au chargement de la caisse (avertissement). */
  stock?: number;
  commissionable?: boolean;
  customerCardId: string | null;
  name: string;
  /** Prix catalogue. */
  listPrice: number;
  /** Prix facturé (0 si réglé par carte). */
  unitPrice: number;
  quantity: number;
  employeeId: string | null;
};

export function serviceLine(
  service: Pick<PosService, "id" | "name" | "price">,
  employeeId: string | null,
  key = newKey(),
): CartLine {
  return {
    key,
    kind: "SERVICE",
    serviceId: service.id,
    cardPlanId: null,
    customerCardId: null,
    name: service.name,
    listPrice: service.price,
    unitPrice: service.price,
    quantity: 1,
    employeeId,
  };
}

let seq = 0;
export function newKey() {
  return `l${Date.now().toString(36)}${(seq++).toString(36)}`;
}
