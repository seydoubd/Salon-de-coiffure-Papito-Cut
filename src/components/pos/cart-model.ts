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
  /** Le caissier a retiré le forfait de cette ligne : ne plus le réappliquer automatiquement. */
  cardDeclined?: boolean;
  /** Prestation réglée avec le forfait acheté dans ce même panier. */
  newCardPlanId?: string | null;
  /** Ligne CARD : conditions du forfait (prestations incluses, nombre de séances). */
  planServiceIds?: string[];
  planSessions?: number;
  name: string;
  /** Prix catalogue. */
  listPrice: number;
  /** Prix facturé (0 si réglé par carte). */
  unitPrice: number;
  /** Prix modifié en caisse (validé par le code PIN d'un responsable). */
  priceOverride?: number | null;
  /** Prestation ou produit offert au client : ligne à 0 (validé par le code PIN d'un responsable). */
  offered?: boolean;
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

/** Un forfait couvre toutes les prestations (pas les produits ni les forfaits). */
export function planCovers(serviceId: string | null): boolean {
  return !!serviceId;
}

/** Prestation « habituelle » du forfait : décomptée en priorité. */
function isUsual(serviceIds: string[] | undefined, serviceId: string | null): boolean {
  return !serviceIds?.length || (!!serviceId && serviceIds.includes(serviceId));
}

/**
 * Garde les prestations « réglées par le forfait acheté » cohérentes avec le panier :
 * si le forfait est retiré ou n'a plus assez de séances, la prestation repasse au prix normal.
 */
export function syncNewCardLines(lines: CartLine[]): CartLine[] {
  const left = new Map<string, number>();
  for (const l of lines) if (l.kind === "CARD" && l.cardPlanId) left.set(l.cardPlanId, l.planSessions ?? 0);
  return lines.map((l) => {
    if (!l.newCardPlanId) return l;
    const remaining = left.get(l.newCardPlanId) ?? 0;
    if (remaining < l.quantity) return { ...l, newCardPlanId: null, unitPrice: l.listPrice };
    left.set(l.newCardPlanId, remaining - l.quantity);
    return l;
  });
}

/** Carte du client utilisable en caisse (sous-ensemble de la réponse de l'API). */
export type CardBalance = { id: string; remainingSessions: number; serviceIds: string[] };

/**
 * Le client a déjà un forfait en cours : chaque prestation couverte est décomptée d'office
 * (une séance de plus, prix 0) au lieu d'être encaissée. Le caissier peut toujours retirer
 * le forfait d'une ligne ; elle n'est alors plus modifiée.
 */
export function applyCustomerCards(lines: CartLine[], cards: CardBalance[]): CartLine[] {
  if (!cards.length) return lines;
  const left = new Map(cards.map((c) => [c.id, c.remainingSessions]));
  for (const l of lines)
    if (l.customerCardId) left.set(l.customerCardId, (left.get(l.customerCardId) ?? 0) - l.quantity);
  const assigned = new Map<string, string>();
  // Deux passes : d'abord les prestations habituelles de chaque forfait, puis toutes les autres.
  for (const usualOnly of [true, false]) {
    for (const l of lines) {
      if (
        l.kind !== "SERVICE" ||
        !l.serviceId ||
        l.customerCardId ||
        l.newCardPlanId ||
        l.offered ||
        (l.priceOverride ?? null) !== null ||
        l.cardDeclined ||
        assigned.has(l.key)
      )
        continue;
      const card = cards.find(
        (c) => (!usualOnly || isUsual(c.serviceIds, l.serviceId)) && (left.get(c.id) ?? 0) >= l.quantity,
      );
      if (!card) continue;
      left.set(card.id, (left.get(card.id) ?? 0) - l.quantity);
      assigned.set(l.key, card.id);
    }
  }
  if (!assigned.size) return lines;
  return lines.map((l) => (assigned.has(l.key) ? { ...l, customerCardId: assigned.get(l.key)!, unitPrice: 0 } : l));
}

/** Première séance comptée d'office : le forfait acheté règle une prestation couverte du panier. */
export function applyNewPlan(lines: CartLine[], planId: string): CartLine[] {
  const plan = lines.find((l) => l.kind === "CARD" && l.cardPlanId === planId);
  if (!plan) return lines;
  const open = lines.filter(
    (l) => l.kind === "SERVICE" && !l.customerCardId && !l.newCardPlanId && planCovers(l.serviceId),
  );
  const target = open.find((l) => isUsual(plan.planServiceIds, l.serviceId)) ?? open[0];
  if (!target) return lines;
  return syncNewCardLines(lines.map((l) => (l.key === target.key ? { ...l, newCardPlanId: planId, unitPrice: 0 } : l)));
}
