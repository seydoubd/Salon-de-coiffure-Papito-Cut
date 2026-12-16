"use client";
import { useMemo, useReducer } from "react";
import { computeCart, type DiscountInput } from "@/lib/domain/cart";
import { percentToBps } from "@/lib/domain/money";
import {
  applyCustomerCards,
  applyLoyaltyReward,
  applyNewPlan,
  newKey,
  planCovers,
  serviceLine,
  syncNewCardLines,
  type CardBalance,
  type CartLine,
  type PosCardPlan,
  type PosCustomer,
  type PosProduct,
  type PosService,
} from "./cart-model";

export {
  serviceLine,
  type CartLine,
  type PosCardPlan,
  type PosCustomer,
  type PosEmployee,
  type PosProduct,
  type PosService,
} from "./cart-model";

export type HomeDraft = { travelFee: number; address: string } | null;
export type DiscountDraft = { type: "AMOUNT" | "PERCENT"; value: number } | null;

type State = {
  lines: CartLine[];
  customer: PosCustomer | null;
  discount: DiscountDraft;
  appointmentId: string | null;
  queueTicketId: string | null;
  /** Prestation à domicile : frais de déplacement et adresse. */
  home: HomeDraft;
  lastAddedKey: string | null;
  /** Code PIN du responsable qui a validé la réduction ou les prix modifiés de ce panier. */
  approvalPin: string | null;
  /** Vente oubliée : jour de la prestation ("yyyy-MM-dd"). Null = aujourd'hui. */
  saleDate: string | null;
};

/** Panier conservé sur l'appareil entre deux pages (sans le code PIN). */
export type SavedCart = Pick<
  State,
  "lines" | "customer" | "discount" | "appointmentId" | "queueTicketId" | "home" | "saleDate"
>;

type Action =
  | { type: "add"; service: PosService; employeeId?: string | null }
  | { type: "addPlan"; plan: PosCardPlan }
  | { type: "addProduct"; product: PosProduct }
  | { type: "useCard"; key: string; cardId: string | null }
  | { type: "useNewCard"; key: string; planId: string | null }
  /** Décompte d'office les prestations couvertes par un forfait en cours du client. */
  | { type: "autoCards"; cards: CardBalance[] }
  | { type: "loyaltyReward"; key: string; on: boolean; cap: number }
  | { type: "remove"; key: string }
  | { type: "quantity"; key: string; delta: number }
  | { type: "employee"; key: string; employeeId: string | null }
  | { type: "customer"; customer: PosCustomer | null }
  | { type: "discount"; discount: DiscountDraft }
  | { type: "price"; key: string; price: number }
  | { type: "offer"; key: string; offered: boolean }
  | { type: "approval"; pin: string }
  | { type: "home"; home: HomeDraft }
  | { type: "saleDate"; date: string | null }
  | { type: "reset"; initial?: Partial<State> };

const empty: State = {
  lines: [],
  customer: null,
  discount: null,
  appointmentId: null,
  queueTicketId: null,
  home: null,
  lastAddedKey: null,
  approvalPin: null,
  saleDate: null,
};

function reducer(state: State, action: Action): State {
  const next = baseReducer(state, action);
  return next.lines === state.lines ? next : { ...next, lines: syncNewCardLines(next.lines) };
}

function baseReducer(state: State, action: Action): State {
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
      // Forfait acheté dans ce panier et pas encore utilisé : il règle d'office la prestation.
      const plan = state.lines.find(
        (l) =>
          l.kind === "CARD" &&
          planCovers(l, line.serviceId) &&
          !state.lines.some((x) => x.newCardPlanId === l.cardPlanId),
      );
      const lines = [...state.lines, line];
      return { ...state, lines: plan ? applyNewPlan(lines, plan.cardPlanId!) : lines, lastAddedKey: line.key };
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
        planServiceIds: action.plan.serviceIds,
        planSessions: action.plan.sessions,
        name: action.plan.name,
        listPrice: action.plan.price,
        unitPrice: action.plan.price,
        quantity: 1,
        employeeId: null,
      };
      return { ...state, lines: applyNewPlan([...state.lines, line], action.plan.id), lastAddedKey: null };
    }
    case "addProduct": {
      const existing = state.lines.find((l) => l.kind === "PRODUCT" && l.productId === action.product.id);
      if (existing) {
        return {
          ...state,
          lines: state.lines.map((l) => (l === existing ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l)),
          lastAddedKey: null,
        };
      }
      const line: CartLine = {
        key: newKey(),
        kind: "PRODUCT",
        serviceId: null,
        cardPlanId: null,
        productId: action.product.id,
        stock: action.product.stock,
        commissionable: action.product.commissionable,
        customerCardId: null,
        name: action.product.name,
        listPrice: action.product.price,
        unitPrice: action.product.price,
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
            ? {
                ...l,
                customerCardId: action.cardId,
                cardDeclined: action.cardId === null,
                loyaltyReward: false,
                newCardPlanId: null,
                offered: false,
                unitPrice: action.cardId ? 0 : (l.priceOverride ?? l.listPrice),
              }
            : l,
        ),
        lastAddedKey: null,
      };
    case "autoCards": {
      const lines = applyCustomerCards(state.lines, action.cards);
      return lines === state.lines ? state : { ...state, lines };
    }
    case "useNewCard":
      return {
        ...state,
        lines: state.lines.map((l) =>
          l.key === action.key
            ? {
                ...l,
                newCardPlanId: action.planId,
                customerCardId: null,
                loyaltyReward: false,
                offered: false,
                unitPrice: action.planId ? 0 : (l.priceOverride ?? l.listPrice),
              }
            : l,
        ),
        lastAddedKey: null,
      };
    case "loyaltyReward":
      return {
        ...state,
        lines: applyLoyaltyReward(state.lines, action.key, action.on, action.cap),
        lastAddedKey: null,
      };
    case "remove":
      return { ...state, lines: state.lines.filter((l) => l.key !== action.key), lastAddedKey: null };
    case "quantity":
      return {
        ...state,
        lines: state.lines
          .map((l) =>
            l.key === action.key
              ? {
                  ...l,
                  quantity: Math.min(99, l.quantity + action.delta),
                  ...(l.loyaltyReward ? { loyaltyReward: false, unitPrice: l.listPrice } : {}),
                }
              : l,
          )
          .filter((l) => l.quantity > 0),
      };
    case "employee":
      return {
        ...state,
        lines: state.lines.map((l) => (l.key === action.key ? { ...l, employeeId: action.employeeId } : l)),
        lastAddedKey: null,
      };
    case "customer":
      // Les cartes appartiennent au client : changer de client retire leur utilisation.
      return {
        ...state,
        customer: action.customer,
        lines:
          action.customer?.id === state.customer?.id
            ? state.lines
            : state.lines.map((l) =>
                l.customerCardId || l.cardDeclined || l.loyaltyReward
                  ? {
                      ...l,
                      customerCardId: null,
                      cardDeclined: false,
                      loyaltyReward: false,
                      unitPrice: l.priceOverride ?? l.listPrice,
                    }
                  : l,
              ),
      };
    case "discount":
      return { ...state, discount: action.discount };
    case "price":
      return {
        ...state,
        lines: state.lines.map((l) =>
          l.key === action.key
            ? {
                ...l,
                priceOverride: action.price === l.listPrice ? null : action.price,
                loyaltyReward: false,
                offered: false,
                unitPrice: l.customerCardId || l.newCardPlanId ? 0 : action.price,
              }
            : l,
        ),
        lastAddedKey: null,
      };
    case "offer":
      return {
        ...state,
        lines: state.lines.map((l) =>
          l.key === action.key && l.kind !== "CARD" && !l.customerCardId && !l.newCardPlanId
            ? {
                ...l,
                offered: action.offered,
                loyaltyReward: false,
                priceOverride: null,
                unitPrice: action.offered ? 0 : l.listPrice,
              }
            : l,
        ),
        lastAddedKey: null,
      };
    case "approval":
      return { ...state, approvalPin: action.pin };
    case "home":
      return { ...state, home: action.home };
    case "saleDate":
      return { ...state, saleDate: action.date };
    case "reset":
      return { ...empty, ...action.initial };
  }
}

export function toDiscountInput(d: DiscountDraft): DiscountInput {
  if (!d || d.value <= 0) return null;
  return d.type === "PERCENT"
    ? { type: "PERCENT", value: percentToBps(d.value) }
    : { type: "AMOUNT", value: Math.round(d.value) };
}

export function useCart(initial?: Partial<State>) {
  const [state, dispatch] = useReducer(reducer, { ...empty, ...initial });
  const totals = useMemo(() => {
    const cart = computeCart(
      state.lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })),
      toDiscountInput(state.discount),
    );
    // Les frais de déplacement s'ajoutent après la réduction.
    const travelFee = state.home?.travelFee ?? 0;
    return { ...cart, travelFee, total: cart.total + travelFee };
  }, [state.lines, state.discount, state.home]);
  const itemCount = state.lines.reduce((a, l) => a + l.quantity, 0);
  const missingStylist = state.lines.filter((l) => l.kind === "SERVICE" && !l.employeeId).map((l) => l.key);
  return { state, dispatch, totals, itemCount, missingStylist };
}
export type CartApi = ReturnType<typeof useCart>;
