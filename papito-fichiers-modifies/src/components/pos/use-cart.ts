"use client";
import { useMemo, useReducer } from "react";
import { computeCart, type DiscountInput } from "@/lib/domain/cart";
import { percentToBps } from "@/lib/domain/money";

export type PosService = {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  categoryId: string | null;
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
 * - CARD : vente d'une carte d'abonnement.
 */
export type CartLine = {
  key: string;
  kind: "SERVICE" | "CARD";
  serviceId: string | null;
  cardPlanId: string | null;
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
export type DiscountDraft = { type: "AMOUNT" | "PERCENT"; value: number } | null;

type State = {
  lines: CartLine[];
  customer: PosCustomer | null;
  discount: DiscountDraft;
  appointmentId: string | null;
  lastAddedKey: string | null;
  /** Lignes où le forfait a été retiré à la main : il n'est plus appliqué automatiquement. */
  cardOptOut: string[];
};

export type PersistedCart = Pick<State, "lines" | "customer" | "discount" | "appointmentId" | "cardOptOut">;

type Action =
  | { type: "add"; service: PosService; employeeId?: string | null }
  | { type: "addPlan"; plan: PosCardPlan }
  | { type: "useCard"; key: string; cardId: string | null }
  | { type: "autoCards"; assignments: { key: string; cardId: string }[] }
  | { type: "remove"; key: string }
  | { type: "quantity"; key: string; delta: number }
  | { type: "employee"; key: string; employeeId: string | null }
  | { type: "customer"; customer: PosCustomer | null }
  | { type: "discount"; discount: DiscountDraft }
  | { type: "reset"; initial?: Partial<State> };

let seq = 0;
function newKey() {
  return `l${Date.now().toString(36)}${(seq++).toString(36)}`;
}

const empty: State = {
  lines: [],
  customer: null,
  discount: null,
  appointmentId: null,
  lastAddedKey: null,
  cardOptOut: [],
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "add": {
      // Un second clic sur la dernière prestation ajoutée (même coiffeur) augmente la quantité.
      const last = state.lines.find((l) => l.key === state.lastAddedKey);
      if (
        last &&
        last.kind === "SERVICE" &&
        last.serviceId === action.service.id &&
        (action.employeeId ?? null) === null
      ) {
        return {
          ...state,
          lines: state.lines.map((l) => (l.key === last.key ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l)),
        };
      }
      const line = serviceLine(action.service, action.employeeId ?? null);
      return { ...state, lines: [...state.lines, line], lastAddedKey: line.key };
    }
    case "addPlan": {
      const existing = state.lines.find((l) => l.kind === "CARD" && l.cardPlanId === action.plan.id);
      if (existing) {
        return {
          ...state,
          lines: state.lines.map((l) => (l === existing ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l)),
        };
      }
      const line: CartLine = {
        key: newKey(),
        kind: "CARD",
        serviceId: null,
        cardPlanId: action.plan.id,
        customerCardId: null,
        name: action.plan.name,
        listPrice: action.plan.price,
        unitPrice: action.plan.price,
        quantity: 1,
        employeeId: null,
      };
      return { ...state, lines: [...state.lines, line], lastAddedKey: null };
    }
    case "useCard":
      return {
        ...state,
        lines: state.lines.map((l) =>
          l.key === action.key
            ? { ...l, customerCardId: action.cardId, unitPrice: action.cardId ? 0 : l.listPrice }
            : l,
        ),
        lastAddedKey: null,
        cardOptOut: action.cardId
          ? state.cardOptOut.filter((k) => k !== action.key)
          : [...state.cardOptOut.filter((k) => k !== action.key), action.key],
      };
    case "autoCards": {
      const byKey = new Map(action.assignments.map((a) => [a.key, a.cardId]));
      return {
        ...state,
        lines: state.lines.map((l) =>
          byKey.has(l.key) ? { ...l, customerCardId: byKey.get(l.key)!, unitPrice: 0 } : l,
        ),
      };
    }
    case "remove":
      return { ...state, lines: state.lines.filter((l) => l.key !== action.key), lastAddedKey: null };
    case "quantity":
      return {
        ...state,
        lines: state.lines
          .map((l) => (l.key === action.key ? { ...l, quantity: Math.min(99, l.quantity + action.delta) } : l))
          .filter((l) => l.quantity > 0),
      };
    case "employee":
      return {
        ...state,
        lines: state.lines.map((l) => (l.key === action.key ? { ...l, employeeId: action.employeeId } : l)),
        lastAddedKey: null,
      };
    case "customer":
      // Les cartes appartiennent à la cliente : changer de cliente retire leur utilisation.
      return {
        ...state,
        customer: action.customer,
        cardOptOut: action.customer?.id === state.customer?.id ? state.cardOptOut : [],
        lines:
          action.customer?.id === state.customer?.id
            ? state.lines
            : state.lines.map((l) => (l.customerCardId ? { ...l, customerCardId: null, unitPrice: l.listPrice } : l)),
      };
    case "discount":
      return { ...state, discount: action.discount };
    case "reset":
      return { ...empty, ...action.initial };
  }
}

/**
 * Forfait appliqué automatiquement : chaque prestation du panier non encore réglée par forfait
 * utilise le premier forfait actif de la cliente qui la couvre et a assez de séances.
 */
export function autoCardAssignments(
  lines: CartLine[],
  cards: { id: string; remainingSessions: number; serviceIds: string[] }[],
  optOut: string[],
): { key: string; cardId: string }[] {
  if (!cards.length) return [];
  const left = new Map(cards.map((c) => [c.id, c.remainingSessions]));
  for (const l of lines)
    if (l.customerCardId) left.set(l.customerCardId, (left.get(l.customerCardId) ?? 0) - l.quantity);
  const out: { key: string; cardId: string }[] = [];
  for (const l of lines) {
    if (l.kind !== "SERVICE" || !l.serviceId || l.customerCardId || optOut.includes(l.key)) continue;
    const card = cards.find(
      (c) => (c.serviceIds.length === 0 || c.serviceIds.includes(l.serviceId!)) && (left.get(c.id) ?? 0) >= l.quantity,
    );
    if (!card) continue;
    left.set(card.id, (left.get(card.id) ?? 0) - l.quantity);
    out.push({ key: l.key, cardId: card.id });
  }
  return out;
}

export function toDiscountInput(d: DiscountDraft): DiscountInput {
  if (!d || d.value <= 0) return null;
  return d.type === "PERCENT"
    ? { type: "PERCENT", value: percentToBps(d.value) }
    : { type: "AMOUNT", value: Math.round(d.value) };
}

export function useCart(initial?: Partial<State>) {
  const [state, dispatch] = useReducer(reducer, { ...empty, ...initial });
  const totals = useMemo(
    () =>
      computeCart(
        state.lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })),
        toDiscountInput(state.discount),
      ),
    [state.lines, state.discount],
  );
  const itemCount = state.lines.reduce((a, l) => a + l.quantity, 0);
  const missingStylist = state.lines.filter((l) => l.kind === "SERVICE" && !l.employeeId).map((l) => l.key);
  return { state, dispatch, totals, itemCount, missingStylist };
}
export type CartApi = ReturnType<typeof useCart>;
