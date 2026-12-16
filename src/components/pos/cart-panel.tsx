"use client";
import {
  AlertCircle,
  CalendarDays,
  Gift,
  Hourglass,
  House,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Ticket,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { planCovers } from "./cart-model";
import { useCustomerCards, type UsableCardDto } from "@/hooks/use-customer-cards";
import { useCustomerLoyalty } from "@/hooks/use-customer-loyalty";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type CheckoutMethod } from "@/lib/domain/constants";
import { BACKDATE_MAX_DAYS, dayStart, shiftYmd, toYmd } from "@/lib/domain/dates";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CustomerPicker } from "./customer-picker";
import { useApproval } from "./approval";
import { DiscountControl } from "./discount-control";
import { PriceControl } from "./price-control";
import { ReferrerQuickPick } from "./referrer-quick-pick";
import type { CartApi, HomeDraft, PosEmployee } from "./use-cart";
import { PaymentMethodIcon } from "@/components/shared/payment-method-icon";

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Panier de la caisse : client, lignes avec coiffeur, réduction, total, encaissement. */
export function CartPanel({
  cart,
  employees,
  currency,
  tz,
  method,
  onMethodChange,
  onCheckout,
  onCheckoutLater,
  homeTravelFee,
  className,
}: {
  cart: CartApi;
  employees: PosEmployee[];
  currency: string;
  tz: string;
  /** Moyen de paiement choisi dans le panier. */
  method: CheckoutMethod;
  onMethodChange: (m: CheckoutMethod) => void;
  onCheckout: () => void;
  /** Le client paiera plus tard (vente en attente). */
  onCheckoutLater?: () => void;
  /** Frais de déplacement proposés pour une prestation à domicile (Paramètres). */
  homeTravelFee: number;
  className?: string;
}) {
  const { state, dispatch, totals, missingStylist } = cart;
  const { needsApproval, approve } = useApproval();

  /** Réduction ou prix modifié : un caissier fait valider par un responsable (une fois par vente). */
  async function withApproval(what: string, apply: () => void) {
    if (needsApproval && !state.approvalPin) {
      const pin = await approve(what);
      if (pin === null) return;
      if (pin) dispatch({ type: "approval", pin });
    }
    apply();
  }
  const { data: cards = [] } = useCustomerCards(state.customer?.id);
  const { data: loyalty } = useCustomerLoyalty(state.customer?.id);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const rewardInCart = state.lines.some((l) => l.loyaltyReward);
  // Hors ligne, la coupe offerte n'est pas proposée (la récompense doit être vérifiée en ligne).
  const rewardAvailable = online && !!loyalty?.enabled && loyalty.rewards > 0;

  // Forfait en cours : la prestation couverte compte une séance au lieu d'être encaissée.
  useEffect(() => {
    if (cards.length) dispatch({ type: "autoCards", cards });
  }, [cards, state.lines, dispatch]);

  // Séances demandées par carte dans le panier, pour ne jamais dépasser le solde.
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of state.lines)
      if (l.customerCardId) m.set(l.customerCardId, (m.get(l.customerCardId) ?? 0) + l.quantity);
    return m;
  }, [state.lines]);
  const overused = cards.filter((c) => (usage.get(c.id) ?? 0) > c.remainingSessions);
  const unknownCard = state.lines.some((l) => l.customerCardId && !cards.some((c) => c.id === l.customerCardId));
  const planWithoutCustomer = !state.customer && state.lines.some((l) => l.kind === "CARD");
  const blocker = planWithoutCustomer
    ? "Choisissez le client qui paie le forfait."
    : overused.length
      ? `Pas assez de séances sur le forfait « ${overused[0].name} ».`
      : missingStylist.length
        ? "Choisissez le coiffeur de chaque prestation pour encaisser."
        : null;
  const canCheckout = state.lines.length > 0 && !blocker && !unknownCard;

  function eligibleCards(serviceId: string | null, lineKey: string): UsableCardDto[] {
    if (!serviceId) return [];
    return cards.filter((c) => {
      const usedElsewhere = state.lines
        .filter((l) => l.key !== lineKey && l.customerCardId === c.id)
        .reduce((a, l) => a + l.quantity, 0);
      return (c.serviceIds.length === 0 || c.serviceIds.includes(serviceId)) && c.remainingSessions - usedElsewhere > 0;
    });
  }

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="border-border border-b p-4">
        <div className="kicker-muted mb-2">Client</div>
        <CustomerPicker
          customer={state.customer}
          onChange={(c) => dispatch({ type: "customer", customer: c })}
          tz={tz}
        />
        {cards.length > 0 && (
          <div className="mt-2 flex flex-col gap-1.5" data-testid="customer-cards">
            {cards.map((c) => (
              <div key={c.id} className="bg-brand-soft/70 flex items-center gap-2 rounded-[10px] px-3 py-2 text-sm">
                <Ticket className="text-brand size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                <span className="tabular shrink-0 font-bold">
                  {c.remainingSessions - (usage.get(c.id) ?? 0)}/{c.totalSessions}
                </span>
              </div>
            ))}
          </div>
        )}
        {loyalty?.enabled && (
          <div
            className={cn(
              "mt-2 flex items-center gap-2 rounded-[10px] px-3 py-2 text-sm",
              rewardAvailable ? "bg-brand text-white" : "bg-muted",
            )}
            data-testid="pos-loyalty"
          >
            <Gift className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-semibold">
              {rewardAvailable
                ? `Coupe offerte disponible${loyalty.rewards > 1 ? ` (${loyalty.rewards})` : ""}`
                : loyalty.referralPending
                  ? "1re visite : +1 tampon parrainage"
                  : "Fidélité"}
            </span>
            <span className="tabular shrink-0 font-bold">
              {loyalty.stamps}/{loyalty.stampsForReward}
            </span>
          </div>
        )}
        {/* Hors ligne, le parrain ne peut pas être enregistré : le lien est masqué. */}
        {online && state.customer && loyalty?.canSetReferrer && <ReferrerQuickPick customerId={state.customer.id} />}
      </div>

      <div className="flex items-center justify-between px-4 pt-4 pb-1">
        <div className="kicker">Panier</div>
        {state.lines.length > 0 && (
          <button
            onClick={() => dispatch({ type: "reset" })}
            className="text-muted-foreground hover:text-destructive text-xs font-semibold"
          >
            Vider
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {state.lines.length === 0 ? (
          <div className="text-muted-foreground flex h-full min-h-48 flex-col items-center justify-center text-center">
            <ShoppingBag className="text-faint mb-3 size-10" />
            <p className="text-foreground text-[15px] font-semibold">Le panier est vide</p>
            <p className="mt-1 max-w-[16rem] text-sm">Touchez une prestation ou un produit pour l&apos;ajouter.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3 pt-2">
            {state.lines.map((line) => {
              const isPlan = line.kind === "CARD";
              const isProduct = line.kind === "PRODUCT";
              const missing = line.kind === "SERVICE" && !line.employeeId;
              const usable = line.kind === "SERVICE" ? eligibleCards(line.serviceId, line.key) : [];
              const shortStock = isProduct && line.stock !== undefined && line.quantity > line.stock;
              const usedCard = cards.find((c) => c.id === line.customerCardId);
              // Forfaits achetés dans ce panier qui couvrent la prestation (première séance).
              const newPlans =
                line.kind === "SERVICE"
                  ? state.lines.filter((p) => p.kind === "CARD" && planCovers(p, line.serviceId))
                  : [];
              const canReward =
                line.kind === "SERVICE" &&
                !!line.grantsStamp &&
                !line.customerCardId &&
                !line.newCardPlanId &&
                !!loyalty &&
                (line.loyaltyReward || (rewardAvailable && !rewardInCart));
              return (
                <li
                  key={line.key}
                  className={cn(
                    "animate-fade-in rounded-asym-sm bg-card border p-3.5",
                    missing ? "border-warning/50" : "border-border",
                  )}
                  data-testid="cart-line"
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 truncate text-[15px] font-bold">
                        {isPlan && <Ticket className="text-brand size-4 shrink-0" />}
                        {isProduct && <Package className="text-muted-foreground size-4 shrink-0" />}
                        {line.name}
                      </div>
                      <div className="tabular text-muted-foreground text-sm font-semibold">
                        {line.loyaltyReward ? (
                          <>
                            <span className="text-brand">Fidélité</span>{" "}
                            <span className="line-through opacity-60">{formatNumber(line.listPrice)}</span>{" "}
                            {formatNumber(line.unitPrice)} {currency}
                          </>
                        ) : line.customerCardId || line.newCardPlanId ? (
                          <>
                            <span className="text-brand">Forfait</span>{" "}
                            <span className="line-through opacity-60">{formatNumber(line.listPrice)}</span> 0 {currency}
                          </>
                        ) : (
                          <>
                            {line.kind === "CARD" ? (
                              <>
                                {formatNumber(line.unitPrice)} {currency}
                              </>
                            ) : (
                              <PriceControl
                                listPrice={line.listPrice}
                                price={line.unitPrice}
                                offered={!!line.offered}
                                currency={currency}
                                onChange={(price) =>
                                  void withApproval("modifier un prix", () =>
                                    dispatch({ type: "price", key: line.key, price }),
                                  )
                                }
                                onOffer={(offered) =>
                                  offered
                                    ? void withApproval(`offrir « ${line.name} »`, () =>
                                        dispatch({ type: "offer", key: line.key, offered }),
                                      )
                                    : dispatch({ type: "offer", key: line.key, offered })
                                }
                              />
                            )}
                            {line.quantity > 1 && (
                              <>
                                {" "}
                                × {line.quantity} = {formatNumber(line.unitPrice * line.quantity)}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon-sm"
                        onClick={() => dispatch({ type: "quantity", key: line.key, delta: -1 })}
                        aria-label="Diminuer la quantité"
                      >
                        <Minus />
                      </Button>
                      <span className="tabular w-6 text-center font-bold" aria-label="Quantité">
                        {line.quantity}
                      </span>
                      <Button
                        variant="outline"
                        size="icon-sm"
                        onClick={() => dispatch({ type: "quantity", key: line.key, delta: 1 })}
                        aria-label="Augmenter la quantité"
                      >
                        <Plus />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => dispatch({ type: "remove", key: line.key })}
                        aria-label={`Supprimer ${line.name}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                  {(usable.length > 0 || usedCard || newPlans.length > 0 || canReward) && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {canReward && (
                        <button
                          onClick={() =>
                            dispatch({
                              type: "loyaltyReward",
                              key: line.key,
                              on: !line.loyaltyReward,
                              cap: loyalty!.rewardCap,
                            })
                          }
                          aria-pressed={!!line.loyaltyReward}
                          className={cn(
                            "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
                            line.loyaltyReward
                              ? "border-brand bg-brand text-white"
                              : "border-brand/40 bg-brand-soft/50 text-accent-foreground hover:border-brand",
                          )}
                          data-testid="use-loyalty-reward"
                        >
                          <Gift className="size-3.5" />
                          {line.loyaltyReward ? "Coupe offerte (fidélité)" : "Offrir avec la fidélité"}
                        </button>
                      )}
                      {newPlans.map((p) => {
                        const selected = line.newCardPlanId === p.cardPlanId;
                        return (
                          <button
                            key={p.key}
                            onClick={() =>
                              dispatch({ type: "useNewCard", key: line.key, planId: selected ? null : p.cardPlanId })
                            }
                            aria-pressed={selected}
                            className={cn(
                              "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
                              selected
                                ? "border-brand bg-brand text-white"
                                : "border-brand/40 bg-brand-soft/50 text-accent-foreground hover:border-brand",
                            )}
                            data-testid="use-new-card"
                          >
                            <Ticket className="size-3.5" />
                            {selected ? `1re séance de « ${p.name} »` : `Compter sur « ${p.name} »`}
                          </button>
                        );
                      })}
                      {(usedCard && !usable.some((c) => c.id === usedCard.id) ? [usedCard, ...usable] : usable).map(
                        (c) => {
                          const selected = line.customerCardId === c.id;
                          return (
                            <button
                              key={c.id}
                              onClick={() =>
                                dispatch({ type: "useCard", key: line.key, cardId: selected ? null : c.id })
                              }
                              aria-pressed={selected}
                              className={cn(
                                "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
                                selected
                                  ? "border-brand bg-brand text-white"
                                  : "border-brand/40 bg-brand-soft/50 text-accent-foreground hover:border-brand",
                              )}
                              data-testid="use-card"
                            >
                              <Ticket className="size-3.5" />
                              {selected ? `Réglé par « ${c.name} »` : `Utiliser « ${c.name} »`}
                            </button>
                          );
                        },
                      )}
                    </div>
                  )}
                  {isProduct ? (
                    <>
                      {shortStock && (
                        <p className="text-warning mt-2 flex items-center gap-1 text-xs font-semibold">
                          <AlertCircle className="size-3.5" />
                          {line.stock! <= 0 ? "Stock épuisé" : `Plus que ${line.stock} en stock`} : vérifiez le rayon.
                        </p>
                      )}
                      {line.commissionable && employees.length > 0 && (
                        <div className="mt-3">
                          <div className="text-muted-foreground mb-1.5 text-xs font-bold">Vendu par (facultatif)</div>
                          <EmployeeChips
                            employees={employees}
                            value={line.employeeId}
                            label={`Vendeur pour ${line.name}`}
                            onChange={(id) => dispatch({ type: "employee", key: line.key, employeeId: id })}
                          />
                        </div>
                      )}
                    </>
                  ) : isPlan ? (
                    <p
                      className={cn(
                        "mt-2 text-xs font-semibold",
                        state.customer ? "text-muted-foreground" : "text-warning",
                      )}
                    >
                      {state.customer
                        ? "Séances créditées sur la carte du client après paiement."
                        : "Choisissez le client qui paie le forfait."}
                    </p>
                  ) : (
                    <div className="mt-3">
                      <div
                        className={cn(
                          "mb-1.5 flex items-center gap-1 text-xs font-bold",
                          missing ? "text-warning" : "text-muted-foreground",
                        )}
                      >
                        {missing && <AlertCircle className="size-3.5" />}
                        {missing ? "Choisir le coiffeur" : "Coiffeur"}
                      </div>
                      <EmployeeChips
                        employees={employees}
                        value={line.employeeId}
                        label={`Coiffeur pour ${line.name}`}
                        onChange={(id) => dispatch({ type: "employee", key: line.key, employeeId: id })}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-border bg-card border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between text-[15px]">
          <span className="text-muted-foreground">Sous-total</span>
          <span className="tabular font-semibold">
            {formatNumber(totals.subtotal)} {currency}
          </span>
        </div>
        <div className="-mx-2 mt-1 flex items-center justify-between">
          <DiscountControl
            value={state.discount}
            onChange={(d) =>
              d
                ? void withApproval("accorder une réduction", () => dispatch({ type: "discount", discount: d }))
                : dispatch({ type: "discount", discount: null })
            }
            subtotal={totals.subtotal}
          />
          {totals.discountAmount > 0 && (
            <span className="tabular text-brand px-2 text-[15px] font-semibold">
              − {formatNumber(totals.discountAmount)}
            </span>
          )}
        </div>
        <HomeControl
          value={state.home}
          defaultFee={homeTravelFee}
          currency={currency}
          onChange={(home) => dispatch({ type: "home", home })}
        />
        <SaleDateControl value={state.saleDate} tz={tz} onChange={(date) => dispatch({ type: "saleDate", date })} />
        <div className="border-border mt-2 flex items-baseline justify-between border-t border-dashed pt-3">
          <span className="kicker-muted">Total</span>
          <span className="tabular text-[30px] font-extrabold tracking-[-0.03em]" data-testid="cart-total">
            {formatNumber(totals.total)} <span className="text-base font-bold opacity-55">{currency}</span>
          </span>
        </div>
        {totals.total > 0 && (
          <div className="mt-3">
            <div className="kicker-muted mb-1.5">Paiement</div>
            <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Moyen de paiement">
              {[...PAYMENT_METHODS, "MIXED" as const].map((m) => {
                const selected = method === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onMethodChange(m)}
                    data-testid={`method-${m}`}
                    className={cn(
                      "flex h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-center text-[11px] leading-tight font-bold transition active:scale-95",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:border-foreground/30",
                    )}
                  >
                    <PaymentMethodIcon method={m} className="size-6" />
                    {m === "MIXED" ? "Mixte" : m === "ORANGE_MONEY" ? "OM" : PAYMENT_METHOD_LABELS[m]}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {state.lines.length > 0 && blocker && (
          <p className="text-warning mt-2 text-center text-sm font-semibold">{blocker}</p>
        )}
        <Button
          size="xl"
          variant="brand"
          className="mt-3 w-full"
          disabled={!canCheckout}
          onClick={onCheckout}
          data-testid="checkout"
        >
          {state.lines.length > 0 && totals.total === 0
            ? state.lines.every((l) => l.offered)
              ? "Valider (offert)"
              : "Valider la séance"
            : `Encaisser ${formatNumber(totals.total)} ${currency}${
                method === "MIXED" ? "" : ` · ${method === "ORANGE_MONEY" ? "OM" : PAYMENT_METHOD_LABELS[method]}`
              }`}
        </Button>
        {onCheckoutLater && totals.total > 0 && (
          <Button
            variant="ghost"
            className="text-warning mt-1 w-full"
            disabled={!canCheckout || !state.customer}
            onClick={onCheckoutLater}
            data-testid="checkout-later"
          >
            <Hourglass />
            {state.customer ? "Le client paiera plus tard" : "Payer plus tard : choisissez d'abord le client"}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Prestation à domicile : frais de déplacement (modifiables) et adresse du client. */
/** Date de la vente : aujourd'hui par défaut, modifiable pour une prestation oubliée. */
function SaleDateControl({
  value,
  tz,
  onChange,
}: {
  value: string | null;
  tz: string;
  onChange: (v: string | null) => void;
}) {
  const today = toYmd(new Date(), tz);
  const backdated = !!value && value !== today;
  return (
    <label
      className={cn(
        "-mx-2 mt-1 flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[15px] font-semibold",
        backdated && "bg-warning-soft text-warning",
      )}
    >
      <span className="inline-flex items-center gap-2">
        <CalendarDays className="size-4" />
        {backdated ? `Vente du ${formatDate(dayStart(value!, tz), "EEEE d MMMM", tz)}` : "Date : aujourd'hui"}
      </span>
      <input
        type="date"
        value={value ?? today}
        min={shiftYmd(today, -BACKDATE_MAX_DAYS)}
        max={today}
        onChange={(e) => onChange(!e.target.value || e.target.value === today ? null : e.target.value)}
        aria-label="Date de la vente"
        data-testid="sale-date"
        className="border-border bg-card text-foreground h-9 rounded-lg border px-2 text-sm font-semibold"
      />
    </label>
  );
}

function HomeControl({
  value,
  defaultFee,
  currency,
  onChange,
}: {
  value: HomeDraft;
  defaultFee: number;
  currency: string;
  onChange: (v: HomeDraft) => void;
}) {
  return (
    <div className="mt-1">
      <label className="-mx-2 flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[15px] font-semibold">
        <span className="inline-flex items-center gap-2">
          <House className="size-4" /> À domicile
        </span>
        <span className="flex items-center gap-2">
          {value && value.travelFee > 0 && (
            <span className="tabular font-semibold">+ {formatNumber(value.travelFee)}</span>
          )}
          <Switch
            checked={!!value}
            onCheckedChange={(on) => onChange(on ? { travelFee: defaultFee, address: "" } : null)}
            aria-label="Prestation à domicile"
            data-testid="home-toggle"
          />
        </span>
      </label>
      {value && (
        <div className="mt-1 grid grid-cols-[7.5rem_1fr] gap-2">
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            value={value.travelFee || ""}
            placeholder="0"
            onChange={(e) => onChange({ ...value, travelFee: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            aria-label={`Frais de déplacement (${currency})`}
            data-testid="travel-fee"
          />
          <Input
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
            placeholder="Adresse ou quartier"
            maxLength={200}
            aria-label="Adresse du client"
          />
        </div>
      )}
    </div>
  );
}

function EmployeeChips({
  employees,
  value,
  label,
  onChange,
}: {
  employees: PosEmployee[];
  value: string | null;
  label: string;
  onChange: (id: string | null) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {employees.map((e) => {
        const selected = value === e.id;
        return (
          <button
            key={e.id}
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(selected ? null : e.id)}
            className={cn(
              "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:border-foreground/30",
            )}
          >
            <span className="size-2.5 rounded-full" style={{ background: e.color }} />
            {e.firstName}
          </button>
        );
      })}
    </div>
  );
}
