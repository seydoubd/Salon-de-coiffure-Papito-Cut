"use client";
import { useMemo, useReducer } from "react";
import { computeCart, type DiscountInput } from "@/lib/domain/cart";
import { percentToBps } from "@/lib/domain/money";

export type PosService = { id: string; name: string; price: number; durationMinutes: number; categoryId: string | null };
export type PosEmployee = { id: string; firstName: string; lastName: string; color: string };
export type PosCustomer = { id: string; firstName: string; lastName: string; phone: string | null; lastVisitAt: string | Date | null };

export type CartLine = { key: string; serviceId: string; name: string; unitPrice: number; quantity: number; employeeId: string | null };
export type DiscountDraft = { type: "AMOUNT" | "PERCENT"; value: number } | null;

type State = { lines: CartLine[]; customer: PosCustomer | null; discount: DiscountDraft; appointmentId: string | null; lastAddedKey: string | null };

type Action =
  | { type: "add"; service: PosService; employeeId?: string | null }
  | { type: "remove"; key: string }
  | { type: "quantity"; key: string; delta: number }
  | { type: "employee"; key: string; employeeId: string | null }
  | { type: "customer"; customer: PosCustomer | null }
  | { type: "discount"; discount: DiscountDraft }
  | { type: "reset"; initial?: Partial<State> };

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

const empty: State = { lines: [], customer: null, discount: null, appointmentId: null, lastAddedKey: null };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "add": {
      // Un second clic sur la dernière prestation ajoutée (même coiffeur) augmente la quantité.
      const last = state.lines.find((l) => l.key === state.lastAddedKey);
      if (last && last.serviceId === action.service.id && (action.employeeId ?? null) === null) {
        return { ...state, lines: state.lines.map((l) => (l.key === last.key ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l)) };
      }
      const key = newKey();
      const line: CartLine = {
        key,
        serviceId: action.service.id,
        name: action.service.name,
        unitPrice: action.service.price,
        quantity: 1,
        employeeId: action.employeeId ?? null,
      };
      return { ...state, lines: [...state.lines, line], lastAddedKey: key };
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
      return { ...state, lines: state.lines.map((l) => (l.key === action.key ? { ...l, employeeId: action.employeeId } : l)), lastAddedKey: null };
    case "customer":
      return { ...state, customer: action.customer };
    case "discount":
      return { ...state, discount: action.discount };
    case "reset":
      return { ...empty, ...action.initial };
  }
}

export function toDiscountInput(d: DiscountDraft): DiscountInput {
  if (!d || d.value <= 0) return null;
  return d.type === "PERCENT" ? { type: "PERCENT", value: percentToBps(d.value) } : { type: "AMOUNT", value: Math.round(d.value) };
}

export function useCart(initial?: Partial<State>) {
  const [state, dispatch] = useReducer(reducer, { ...empty, ...initial });
  const totals = useMemo(
    () => computeCart(state.lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })), toDiscountInput(state.discount)),
    [state.lines, state.discount],
  );
  const itemCount = state.lines.reduce((a, l) => a + l.quantity, 0);
  const missingStylist = state.lines.filter((l) => !l.employeeId).map((l) => l.key);
  return { state, dispatch, totals, itemCount, missingStylist };
}
export type CartApi = ReturnType<typeof useCart>;
