"use client";
import { AlertCircle, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CustomerPicker } from "./customer-picker";
import { DiscountControl } from "./discount-control";
import type { CartApi, PosEmployee } from "./use-cart";

/** Panier de la caisse : cliente, lignes avec coiffeur, réduction, total, encaissement. */
export function CartPanel({
  cart,
  employees,
  currency,
  tz,
  onCheckout,
  className,
}: {
  cart: CartApi;
  employees: PosEmployee[];
  currency: string;
  tz: string;
  onCheckout: () => void;
  className?: string;
}) {
  const { state, dispatch, totals, missingStylist } = cart;
  const canCheckout = state.lines.length > 0 && missingStylist.length === 0;

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="border-b border-border p-4">
        <div className="kicker-muted mb-2">Cliente</div>
        <CustomerPicker customer={state.customer} onChange={(c) => dispatch({ type: "customer", customer: c })} tz={tz} />
      </div>

      <div className="flex items-center justify-between px-4 pb-1 pt-4">
        <div className="kicker">Panier</div>
        {state.lines.length > 0 && (
          <button onClick={() => dispatch({ type: "reset" })} className="text-xs font-semibold text-muted-foreground hover:text-destructive">
            Vider
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {state.lines.length === 0 ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center text-center text-muted-foreground">
            <ShoppingBag className="mb-3 size-10 text-faint" />
            <p className="text-[15px] font-semibold text-foreground">Le panier est vide</p>
            <p className="mt-1 max-w-[16rem] text-sm">Touchez une prestation pour l&apos;ajouter.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3 pt-2">
            {state.lines.map((line) => {
              const missing = !line.employeeId;
              return (
                <li
                  key={line.key}
                  className={cn(
                    "animate-fade-in rounded-asym-sm border bg-card p-3.5",
                    missing ? "border-warning/50" : "border-border",
                  )}
                  data-testid="cart-line"
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-bold">{line.name}</div>
                      <div className="tabular text-sm font-semibold text-muted-foreground">
                        {formatNumber(line.unitPrice)} {currency}
                        {line.quantity > 1 && <> × {line.quantity} = {formatNumber(line.unitPrice * line.quantity)}</>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" size="icon-sm" onClick={() => dispatch({ type: "quantity", key: line.key, delta: -1 })} aria-label="Diminuer la quantité">
                        <Minus />
                      </Button>
                      <span className="tabular w-6 text-center font-bold" aria-label="Quantité">
                        {line.quantity}
                      </span>
                      <Button variant="outline" size="icon-sm" onClick={() => dispatch({ type: "quantity", key: line.key, delta: 1 })} aria-label="Augmenter la quantité">
                        <Plus />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => dispatch({ type: "remove", key: line.key })} aria-label={`Supprimer ${line.name}`} className="text-muted-foreground hover:text-destructive">
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className={cn("mb-1.5 flex items-center gap-1 text-xs font-bold", missing ? "text-warning" : "text-muted-foreground")}>
                      {missing && <AlertCircle className="size-3.5" />}
                      {missing ? "Choisir le coiffeur" : "Coiffeur"}
                    </div>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Coiffeur pour ${line.name}`}>
                      {employees.map((e) => {
                        const selected = line.employeeId === e.id;
                        return (
                          <button
                            key={e.id}
                            role="radio"
                            aria-checked={selected}
                            onClick={() => dispatch({ type: "employee", key: line.key, employeeId: selected ? null : e.id })}
                            className={cn(
                              "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
                              selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-foreground/30",
                            )}
                          >
                            <span className="size-2.5 rounded-full" style={{ background: e.color }} />
                            {e.firstName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between text-[15px]">
          <span className="text-muted-foreground">Sous-total</span>
          <span className="tabular font-semibold">
            {formatNumber(totals.subtotal)} {currency}
          </span>
        </div>
        <div className="-mx-2 mt-1 flex items-center justify-between">
          <DiscountControl value={state.discount} onChange={(d) => dispatch({ type: "discount", discount: d })} subtotal={totals.subtotal} />
          {totals.discountAmount > 0 && (
            <span className="tabular px-2 text-[15px] font-semibold text-brand">− {formatNumber(totals.discountAmount)}</span>
          )}
        </div>
        <div className="mt-2 flex items-baseline justify-between border-t border-dashed border-border pt-3">
          <span className="kicker-muted">Total</span>
          <span className="tabular text-[30px] font-extrabold tracking-[-0.03em]" data-testid="cart-total">
            {formatNumber(totals.total)} <span className="text-base font-bold opacity-55">{currency}</span>
          </span>
        </div>
        {state.lines.length > 0 && missingStylist.length > 0 && (
          <p className="mt-2 text-center text-sm font-semibold text-warning">
            Choisissez le coiffeur de chaque prestation pour encaisser.
          </p>
        )}
        <Button size="xl" variant="brand" className="mt-3 w-full" disabled={!canCheckout} onClick={onCheckout} data-testid="checkout">
          Encaisser {formatNumber(totals.total)} {currency}
        </Button>
      </div>
    </div>
  );
}
