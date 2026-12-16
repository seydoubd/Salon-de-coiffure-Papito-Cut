"use client";
import {
  ArrowLeft,
  Check,
  CloudOff,
  HandCoins,
  Hourglass,
  Printer,
  Receipt,
  ShoppingBag,
  Ticket,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useOffline } from "@/components/layout/offline-sync";
import { PaymentMethodIcon } from "@/components/shared/payment-method-icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  type CheckoutMethod,
  type PaymentMethod,
} from "@/lib/domain/constants";
import { computeChange } from "@/lib/domain/payments";
import { formatNumber, formatSaleNumber, fullName } from "@/lib/format";
import { isNetworkFailure, newOpId } from "@/lib/offline/queue";
import { cn } from "@/lib/utils";
import { createSaleAction } from "@/server/actions/sales";
import { Numpad } from "./numpad";
import { toDiscountInput, type CartApi, type PosEmployee } from "./use-cart";

type Step = "method" | "cash" | "mobile" | "mixed" | "later" | "done";
/** `offline` : vente gardée sur l'appareil pendant une coupure, sans numéro tant qu'elle n'est pas envoyée. */
type Done =
  | { offline: false; id: string; number: number; total: number; methods: string; tip: number; amountDue: number }
  | { offline: true; total: number; methods: string; tip: number; amountDue: number };
/** Bonus laissé par le client pour un coiffeur, encaissé en plus du total. */
type Tip = { amount: number; employeeId: string | null };

/** Encaissement : choix du moyen, pavé numérique, paiement mixte, confirmation. */
export function PaymentDialog({
  open,
  onOpenChange,
  cart,
  employees,
  currency,
  initialMethod,
  startLater = false,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cart: CartApi;
  employees: PosEmployee[];
  currency: string;
  /** Moyen choisi dans le panier : le dialogue s'ouvre directement sur cette étape. */
  initialMethod: CheckoutMethod;
  /** Ouvre directement « Payer plus tard ». */
  startLater?: boolean;
  onCompleted: () => void;
}) {
  const saleTotal = cart.totals.total;
  const [tip, setTip] = useState<Tip | null>(null);
  const tipAmount = tip && tip.employeeId ? tip.amount : 0;
  // Ce qui est encaissé : le total de la vente plus le bonus du client.
  const total = saleTotal + tipAmount;
  const [step, setStep] = useState<Step>("method");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [received, setReceived] = useState(0);
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState<Record<PaymentMethod, number>>({ CASH: 0, WAVE: 0, ORANGE_MONEY: 0, CARD: 0 });
  const [activeSplit, setActiveSplit] = useState<PaymentMethod>("CASH");
  // Payer plus tard : acompte éventuel versé maintenant et son moyen de paiement.
  const [advance, setAdvance] = useState(0);
  const [advanceMethod, setAdvanceMethod] = useState<PaymentMethod>("CASH");
  const [done, setDone] = useState<Done | null>(null);
  const [summary, setSummary] = useState<{ customer: string; services: string; stylists: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const offline = useOffline();
  // Identifiant de l'encaissement : un renvoi après une coupure ne crée jamais de seconde vente.
  const [opId, setOpId] = useState(newOpId);

  // Repart d'un encaissement vierge à chaque ouverture.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      // Séance entièrement couverte par un forfait : simple validation, pas de moyen de paiement.
      if (saleTotal === 0) setStep("method");
      else if (startLater) setStep("later");
      else if (initialMethod === "MIXED") setStep("mixed");
      else {
        setMethod(initialMethod);
        setStep(initialMethod === "CASH" ? "cash" : "mobile");
      }
      setReceived(initialMethod === "CASH" ? saleTotal : 0);
      setTip(null);
      setReference("");
      setSplit({ CASH: 0, WAVE: 0, ORANGE_MONEY: 0, CARD: 0 });
      setActiveSplit("CASH");
      setAdvance(0);
      setAdvanceMethod("CASH");
      setDone(null);
      setOpId(newOpId());
    }
  }

  const splitSum = Object.values(split).reduce((a, b) => a + b, 0);
  const remaining = total - splitSum;
  // Tout est réglé par forfait prépayé : rien à encaisser.
  const coveredByCard = total === 0;
  const canValidate =
    !pending &&
    !(tip && tip.amount > 0 && !tip.employeeId) &&
    (coveredByCard ||
      (step === "cash" && received >= total) ||
      step === "mobile" ||
      (step === "mixed" && remaining === 0 && splitSum > 0) ||
      (step === "later" && !!cart.state.customer && advance < saleTotal));

  function submit() {
    if (!canValidate) return;
    const payLater = step === "later" && !coveredByCard;
    const payments = coveredByCard
      ? []
      : payLater
        ? advance > 0
          ? [{ method: advanceMethod, amount: advance, amountReceived: advanceMethod === "CASH" ? advance : null }]
          : []
        : step === "cash"
          ? [{ method: "CASH" as const, amount: total, amountReceived: received }]
          : step === "mobile"
            ? [{ method, amount: total, reference: reference || null }]
            : PAYMENT_METHODS.filter((m) => split[m] > 0).map((m) => ({
                method: m,
                amount: split[m],
                amountReceived: m === "CASH" ? split[m] : null,
              }));
    const { state } = cart;
    const snapshot = {
      customer: state.customer ? fullName(state.customer) : "Client de passage",
      services: state.lines
        .map((l) => (l.quantity > 1 ? `${l.name} ×${l.quantity}` : l.name) + (l.offered ? " (offert)" : ""))
        .join(" + "),
      stylists: [
        ...new Set(state.lines.map((l) => employees.find((e) => e.id === l.employeeId)?.firstName).filter(Boolean)),
      ].join(" / "),
    };
    const input = {
      customerId: state.customer?.id ?? null,
      appointmentId: state.appointmentId,
      queueTicketId: state.queueTicketId,
      saleDate: state.saleDate,
      home: state.home ? { travelFee: state.home.travelFee, address: state.home.address.trim() || null } : null,
      items: state.lines.map((l) =>
        l.kind === "CARD"
          ? { cardPlanId: l.cardPlanId!, quantity: l.quantity }
          : l.kind === "PRODUCT"
            ? {
                productId: l.productId!,
                quantity: l.quantity,
                employeeId: l.employeeId,
                ...(l.offered ? { offered: true } : l.priceOverride != null ? { unitPrice: l.priceOverride } : {}),
              }
            : {
                serviceId: l.serviceId!,
                quantity: l.quantity,
                employeeId: l.employeeId,
                customerCardId: l.customerCardId,
                newCardPlanId: l.newCardPlanId ?? null,
                ...(l.customerCardId || l.newCardPlanId
                  ? {}
                  : l.loyaltyReward
                    ? { loyaltyReward: true }
                    : l.offered
                      ? { offered: true }
                      : l.priceOverride != null
                        ? { unitPrice: l.priceOverride }
                        : {}),
              },
      ),
      discount: toDiscountInput(state.discount),
      tip: !payLater && tipAmount > 0 ? { amount: tipAmount, employeeId: tip!.employeeId! } : null,
      payments,
      payLater,
      note: null,
      approvalPin: state.approvalPin,
    };
    const amountDue = payLater ? saleTotal - advance : 0;
    const methods = coveredByCard
      ? "Réglé par forfait prépayé"
      : payLater
        ? advance > 0
          ? `Acompte ${formatNumber(advance)} (${PAYMENT_METHOD_LABELS[advanceMethod]}) — paiera le reste plus tard`
          : "Paiera plus tard"
        : payments.map((p) => PAYMENT_METHOD_LABELS[p.method]).join(" + ");
    const keepOffline = () => {
      offline.save({
        id: opId,
        kind: "sale",
        payload: input,
        label: `${snapshot.customer} · ${snapshot.services}`,
        amount: total,
      });
      setSummary(snapshot);
      setDone({ offline: true, total: saleTotal, methods, tip: payLater ? 0 : tipAmount, amountDue });
      setStep("done");
      onCompleted();
    };
    // Une coupe offerte par la fidélité ne se garde jamais hors ligne : la récompense
    // pourrait être déjà dépensée au moment de l'envoi différé.
    const hasReward = state.lines.some((l) => l.loyaltyReward);
    const rewardOfflineError = () => {
      toast.error("La coupe offerte demande une connexion internet. Retirez-la ou réessayez une fois connecté.");
    };
    startTransition(async () => {
      if (!navigator.onLine) return hasReward ? rewardOfflineError() : keepOffline();
      let res: Awaited<ReturnType<typeof createSaleAction>>;
      try {
        res = await createSaleAction(input, opId);
      } catch (err) {
        if (isNetworkFailure(err)) return hasReward ? rewardOfflineError() : keepOffline();
        toast.error("Connexion impossible. Réessayez.");
        return;
      }
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSummary(snapshot);
      setDone({
        offline: false,
        ...res.data,
        amountDue: res.data.amountDue ?? amountDue,
        methods,
        tip: payLater ? 0 : tipAmount,
      });
      setStep("done");
      onCompleted();
    });
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (
      e.key === "Enter" &&
      (step !== "method" || coveredByCard) &&
      step !== "done" &&
      (e.target as HTMLElement).tagName !== "BUTTON"
    ) {
      e.preventDefault();
      submit();
    }
  }

  const cashChange = computeChange(total, received);
  const quickCash = [
    ...new Set([
      total,
      Math.ceil(total / 5000) * 5000,
      Math.ceil(total / 10000) * 10000,
      Math.ceil(total / 10000) * 10000 + 10000,
    ]),
  ].filter((v) => v >= total);

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="sm:max-w-xl" onKeyDown={onKeyDown} hideClose={step === "done"}>
        {step === "done" && done && summary ? (
          <div className="flex flex-col items-center px-6 pt-8 pb-6 text-center" data-testid="payment-success">
            <span
              className={cn(
                "grid size-20 place-items-center rounded-full text-white shadow-lg",
                done.offline || done.amountDue > 0 ? "bg-warning shadow-warning/25" : "bg-success shadow-success/25",
              )}
            >
              {done.offline ? (
                <CloudOff className="size-10" />
              ) : done.amountDue > 0 ? (
                <Hourglass className="size-10" />
              ) : (
                <Check className="size-10" strokeWidth={3} />
              )}
            </span>
            <DialogTitle
              className={cn(
                "mt-5 text-sm font-bold tracking-[0.16em] uppercase",
                done.offline || done.amountDue > 0 ? "text-warning" : "text-success",
              )}
            >
              {done.offline
                ? "Gardée hors ligne"
                : done.amountDue > 0
                  ? `En attente · reste ${formatNumber(done.amountDue)} ${currency}`
                  : done.total === 0
                    ? "Séance enregistrée"
                    : "Paiement enregistré"}
            </DialogTitle>
            <DialogDescription className="sr-only">La vente est enregistrée.</DialogDescription>
            <div className="tabular mt-3 text-[44px] leading-none font-extrabold tracking-[-0.04em]">
              {formatNumber(done.total)} <span className="text-xl font-bold opacity-55">{currency}</span>
            </div>
            <div className="rounded-asym-sm bg-muted/70 mt-5 w-full max-w-sm p-4 text-[15px]">
              <div className="font-bold">{summary.customer}</div>
              <div className="text-muted-foreground mt-1">{summary.services}</div>
              {summary.stylists && <div className="text-muted-foreground italic">{summary.stylists}</div>}
              {done.tip > 0 && (
                <div className="mt-1 font-semibold" data-testid="sale-tip">
                  + bonus {formatNumber(done.tip)} {currency} pour{" "}
                  {employees.find((e) => e.id === tip?.employeeId)?.firstName ?? "le coiffeur"}
                </div>
              )}
              <div className="mt-2 font-semibold">{done.methods}</div>
              {done.offline ? (
                <div className="text-warning mt-1 text-xs font-semibold" data-testid="sale-offline">
                  Pas d&apos;internet : la vente part automatiquement au retour de la connexion.
                </div>
              ) : (
                <div className="text-muted-foreground mt-1 text-xs" data-testid="sale-number">
                  {formatSaleNumber(done.number)}
                </div>
              )}
            </div>
            <div className="mt-6 grid w-full max-w-sm gap-2">
              <Button size="xl" variant="brand" onClick={() => onOpenChange(false)} autoFocus data-testid="new-sale">
                <ShoppingBag /> Nouvelle vente
              </Button>
              {!done.offline && (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="lg" asChild>
                    <a href={`/recu/${done.id}?print=1`} target="_blank" rel="noopener">
                      <Printer /> Reçu
                    </a>
                  </Button>
                  <Button variant="outline" size="lg" asChild>
                    <Link href={`/ventes/${done.id}`}>
                      <Receipt /> Transaction
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2">
                {step !== "method" && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setStep("method")}
                    aria-label="Retour"
                    className="-ml-2"
                  >
                    <ArrowLeft />
                  </Button>
                )}
                <DialogTitle>
                  {step === "method"
                    ? "Moyen de paiement"
                    : step === "later"
                      ? "Payer plus tard"
                      : step === "mixed"
                        ? "Paiement mixte"
                        : PAYMENT_METHOD_LABELS[step === "cash" ? "CASH" : method]}
                </DialogTitle>
              </div>
              <DialogDescription>
                Total à encaisser :{" "}
                <span className="tabular text-foreground font-extrabold" data-testid="amount-due">
                  {formatNumber(total)} {currency}
                </span>
                {tipAmount > 0 && <> (dont {formatNumber(tipAmount)} de bonus)</>}
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 pb-5">
              {step !== "later" && (
                <TipControl
                  tip={tip}
                  onChange={(next) => {
                    setTip(next);
                    // En espèces, le montant reçu suit le nouveau total s'il n'avait pas été changé.
                    const nextTotal = saleTotal + (next && next.employeeId ? next.amount : 0);
                    if (step === "cash" && received === total) setReceived(nextTotal);
                  }}
                  employees={employees}
                  suggested={cart.state.lines.find((l) => l.kind === "SERVICE" && l.employeeId)?.employeeId ?? null}
                  currency={currency}
                  change={step === "cash" ? cashChange : 0}
                />
              )}
              {step === "method" && coveredByCard && (
                <div className="rounded-asym-sm bg-brand-soft/60 flex flex-col items-center gap-4 p-6 text-center">
                  <Ticket className="text-brand size-10" />
                  <p className="text-[15px] font-semibold">
                    {cart.state.lines.some((l) => l.customerCardId || l.newCardPlanId)
                      ? "Les prestations sont déjà payées par le forfait prépayé du client."
                      : "Rien à encaisser : c'est offert au client. La vente sera notée à 0 dans la caisse."}
                  </p>
                  <Button
                    size="xl"
                    variant="success"
                    className="w-full"
                    disabled={!canValidate}
                    onClick={submit}
                    data-testid="validate-card"
                  >
                    <Check /> {pending ? "Enregistrement…" : "Valider"}
                  </Button>
                </div>
              )}
              {step === "method" && !coveredByCard && (
                <div className="grid grid-cols-2 gap-3">
                  {PAYMENT_METHODS.map((m) => {
                    return (
                      <button
                        key={m}
                        onClick={() => {
                          setMethod(m);
                          setStep(m === "CASH" ? "cash" : "mobile");
                          if (m === "CASH") setReceived(total);
                        }}
                        className="rounded-asym-sm border-border bg-card hover:border-brand flex h-28 flex-col items-center justify-center gap-2 border-2 text-lg font-extrabold tracking-wide uppercase transition active:scale-[0.97]"
                        data-testid={`pay-${m}`}
                      >
                        <PaymentMethodIcon method={m} className="size-9" />
                        {PAYMENT_METHOD_LABELS[m]}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setStep("mixed")}
                    className="rounded-asym-sm border-border bg-card hover:border-brand col-span-2 flex h-20 items-center justify-center gap-3 border-2 border-dashed text-lg font-extrabold tracking-wide uppercase transition active:scale-[0.98]"
                    data-testid="pay-MIXED"
                  >
                    <PaymentMethodIcon method="MIXED" className="size-7" /> Paiement mixte
                  </button>
                  <button
                    onClick={() => {
                      setAdvance(0);
                      setStep("later");
                    }}
                    className="rounded-asym-sm border-warning/50 bg-warning-soft/40 hover:border-warning text-warning col-span-2 flex h-16 items-center justify-center gap-3 border-2 border-dashed text-base font-extrabold tracking-wide uppercase transition active:scale-[0.98]"
                    data-testid="pay-LATER"
                  >
                    <Hourglass className="size-6" /> Payer plus tard
                  </button>
                </div>
              )}

              {step === "later" && (
                <div className="grid gap-4 sm:grid-cols-[1fr_1.1fr]">
                  <div className="flex flex-col gap-3">
                    {!cart.state.customer && (
                      <p className="bg-warning-soft text-warning rounded-[10px] p-3 text-sm font-semibold">
                        Choisissez d&apos;abord le client dans le panier : il faut savoir qui doit payer.
                      </p>
                    )}
                    <Amount label="Acompte versé maintenant" value={advance} currency={currency} highlight />
                    <Amount
                      label="Reste à payer plus tard"
                      value={Math.max(0, saleTotal - advance)}
                      currency={currency}
                      testId="later-due"
                    />
                    {advance > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {PAYMENT_METHODS.map((m) => (
                          <button
                            key={m}
                            onClick={() => setAdvanceMethod(m)}
                            className={cn(
                              "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition",
                              advanceMethod === m
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-card",
                            )}
                          >
                            <PaymentMethodIcon method={m} className="size-4" />
                            {PAYMENT_METHOD_LABELS[m]}
                          </button>
                        ))}
                      </div>
                    )}
                    {advance >= saleTotal && (
                      <p className="text-destructive text-sm font-semibold">
                        L&apos;acompte couvre tout : encaissez normalement.
                      </p>
                    )}
                    <p className="text-muted-foreground text-sm">
                      Sans acompte, laissez 0. La vente reste « en attente » jusqu&apos;au paiement, dans Transactions.
                    </p>
                  </div>
                  <Numpad value={advance} onChange={setAdvance} />
                </div>
              )}

              {step === "cash" && (
                <div className="grid gap-4 sm:grid-cols-[1fr_1.1fr]">
                  <div className="flex flex-col gap-3">
                    <Amount label="Total" value={total} currency={currency} />
                    <Amount label="Montant reçu" value={received} currency={currency} highlight />
                    <Amount
                      label="Monnaie à rendre"
                      value={cashChange}
                      currency={currency}
                      tone={received >= total ? "success" : "muted"}
                      testId="change"
                    />
                    <div className="flex flex-wrap gap-2">
                      {quickCash.map((v) => (
                        <Button key={v} variant="secondary" size="sm" onClick={() => setReceived(v)}>
                          {formatNumber(v)}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <Numpad value={received} onChange={setReceived} />
                </div>
              )}

              {step === "mobile" && (
                <div className="flex flex-col gap-4">
                  <Amount label="Montant" value={total} currency={currency} highlight />
                  <div className="rounded-asym-sm border-border border p-4">
                    <div className="kicker-muted">Moyen</div>
                    <div className="mt-1 flex items-center gap-2 text-xl font-extrabold">
                      <PaymentMethodIcon method={method} className="size-7" />
                      {PAYMENT_METHOD_LABELS[method]}
                    </div>
                  </div>
                  {method !== "CARD" && (
                    <label className="flex flex-col gap-2 text-sm font-semibold">
                      Référence de transaction (facultatif)
                      <Input
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Ex. TX123456"
                        maxLength={100}
                      />
                    </label>
                  )}
                </div>
              )}

              {step === "mixed" && (
                <div className="grid gap-4 sm:grid-cols-[1fr_1.1fr]">
                  <div className="flex flex-col gap-2">
                    {PAYMENT_METHODS.map((m) => (
                      <button
                        key={m}
                        onClick={() => setActiveSplit(m)}
                        className={cn(
                          "flex h-14 items-center justify-between rounded-[10px] border-2 px-4 text-left transition",
                          activeSplit === m ? "border-brand bg-brand-soft/40" : "border-border bg-card",
                        )}
                        data-testid={`split-${m}`}
                      >
                        <span className="flex items-center gap-2 font-bold">
                          <PaymentMethodIcon method={m} />
                          {PAYMENT_METHOD_LABELS[m]}
                        </span>
                        <span className="tabular text-lg font-extrabold">{formatNumber(split[m])}</span>
                      </button>
                    ))}
                    <div
                      className={cn(
                        "mt-1 flex items-center justify-between rounded-[10px] px-4 py-3",
                        remaining === 0
                          ? "bg-success-soft text-success"
                          : remaining < 0
                            ? "bg-destructive-soft text-destructive"
                            : "bg-warning-soft text-warning",
                      )}
                    >
                      <span className="font-bold">{remaining < 0 ? "Trop perçu" : "Reste"}</span>
                      <span className="tabular text-lg font-extrabold" data-testid="remaining">
                        {formatNumber(Math.abs(remaining))} {currency}
                      </span>
                    </div>
                    {remaining > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSplit((s) => ({ ...s, [activeSplit]: s[activeSplit] + remaining }))}
                      >
                        Mettre le reste en {PAYMENT_METHOD_LABELS[activeSplit]}
                      </Button>
                    )}
                  </div>
                  <Numpad value={split[activeSplit]} onChange={(v) => setSplit((s) => ({ ...s, [activeSplit]: v }))} />
                </div>
              )}
            </DialogBody>
            {step !== "method" && (
              <DialogFooter>
                <Button
                  size="xl"
                  variant="success"
                  className="w-full"
                  disabled={!canValidate}
                  onClick={submit}
                  data-testid="validate-payment"
                >
                  <Check />
                  {pending
                    ? "Enregistrement…"
                    : step === "cash"
                      ? "Valider le paiement"
                      : step === "later"
                        ? "Enregistrer · paiera plus tard"
                        : "Valider"}
                </Button>
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Bonus du client pour un coiffeur : montant et coiffeur, ou la monnaie laissée en bonus. */
function TipControl({
  tip,
  onChange,
  employees,
  suggested,
  currency,
  change,
}: {
  tip: Tip | null;
  onChange: (tip: Tip | null) => void;
  employees: PosEmployee[];
  suggested: string | null;
  currency: string;
  /** Monnaie à rendre en espèces : le client peut la laisser en bonus. */
  change: number;
}) {
  if (!tip) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange({ amount: 0, employeeId: suggested })}
          data-testid="add-tip"
        >
          <HandCoins /> Bonus du client
        </Button>
        {change > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onChange({ amount: change, employeeId: suggested })}
            data-testid="keep-change-tip"
          >
            Garder la monnaie en bonus ({formatNumber(change)})
          </Button>
        )}
      </div>
    );
  }
  return (
    <div
      className="rounded-asym-sm border-brand/40 bg-brand-soft/40 flex flex-col gap-3 border p-3"
      data-testid="tip-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-bold">
          <HandCoins className="text-brand size-4" /> Bonus du client pour le coiffeur
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Retirer le bonus" onClick={() => onChange(null)}>
          <X />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Input
          inputMode="numeric"
          aria-label="Montant du bonus"
          className="tabular h-11 w-36 text-lg font-bold"
          value={tip.amount ? String(tip.amount) : ""}
          placeholder="0"
          onChange={(e) => onChange({ ...tip, amount: Number(e.target.value.replace(/\D/g, "").slice(0, 7) || 0) })}
          autoFocus={!tip.amount}
          data-testid="tip-amount"
        />
        <span className="text-sm font-bold opacity-55">{currency}</span>
        {change > 0 && (
          <Button variant="secondary" size="sm" onClick={() => onChange({ ...tip, amount: tip.amount + change })}>
            + la monnaie ({formatNumber(change)})
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Coiffeur qui reçoit le bonus">
        {employees.map((e) => (
          <button
            key={e.id}
            type="button"
            role="radio"
            aria-checked={tip.employeeId === e.id}
            onClick={() => onChange({ ...tip, employeeId: e.id })}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-semibold transition",
              tip.employeeId === e.id ? "border-brand bg-brand text-white" : "border-border bg-card",
            )}
            data-testid="tip-employee"
          >
            {e.firstName}
          </button>
        ))}
      </div>
      {tip.amount > 0 && !tip.employeeId && (
        <p className="text-warning text-xs font-semibold">Choisissez le coiffeur qui reçoit le bonus.</p>
      )}
    </div>
  );
}

function Amount({
  label,
  value,
  currency,
  highlight,
  tone,
  testId,
}: {
  label: string;
  value: number;
  currency: string;
  highlight?: boolean;
  tone?: "success" | "muted";
  testId?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-asym-sm border p-4",
        highlight ? "border-foreground bg-card" : "border-border bg-muted/50",
        tone === "success" && "border-success/40 bg-success-soft",
      )}
    >
      <div className="kicker-muted">{label}</div>
      <div
        className={cn(
          "tabular mt-1 text-[28px] leading-none font-extrabold tracking-[-0.03em]",
          tone === "success" && "text-success",
        )}
        data-testid={testId}
      >
        {formatNumber(value)} <span className="text-sm font-bold opacity-55">{currency}</span>
      </div>
    </div>
  );
}
