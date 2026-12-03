"use client";
import {
  ArrowLeft,
  Banknote,
  Check,
  CreditCard,
  Hourglass,
  Printer,
  Receipt,
  ShoppingBag,
  Smartphone,
  Split,
  Ticket,
} from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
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
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "@/lib/domain/constants";
import { computeChange } from "@/lib/domain/payments";
import { formatNumber, formatSaleNumber, fullName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { createSaleAction } from "@/server/actions/sales";
import { Numpad } from "./numpad";
import { toDiscountInput, type CartApi, type PosEmployee } from "./use-cart";

type Step = "method" | "cash" | "mobile" | "mixed" | "later" | "done";
type Done = { id: string; number: number; total: number; amountDue: number; methods: string };

const METHOD_ICONS: Record<PaymentMethod, React.ComponentType<{ className?: string }>> = {
  CASH: Banknote,
  WAVE: Smartphone,
  ORANGE_MONEY: Smartphone,
  CARD: CreditCard,
};

/** Encaissement : choix du moyen, pavé numérique, paiement mixte, confirmation. */
export function PaymentDialog({
  open,
  onOpenChange,
  cart,
  employees,
  currency,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cart: CartApi;
  employees: PosEmployee[];
  currency: string;
  onCompleted: () => void;
}) {
  const total = cart.totals.total;
  const [step, setStep] = useState<Step>("method");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [received, setReceived] = useState(0);
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState<Record<PaymentMethod, number>>({ CASH: 0, WAVE: 0, ORANGE_MONEY: 0, CARD: 0 });
  const [activeSplit, setActiveSplit] = useState<PaymentMethod>("CASH");
  const [advance, setAdvance] = useState(0);
  const [advanceMethod, setAdvanceMethod] = useState<PaymentMethod>("CASH");
  const [done, setDone] = useState<Done | null>(null);
  const [summary, setSummary] = useState<{ customer: string; services: string; stylists: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Repart d'un encaissement vierge à chaque ouverture.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStep("method");
      setReceived(0);
      setReference("");
      setSplit({ CASH: 0, WAVE: 0, ORANGE_MONEY: 0, CARD: 0 });
      setActiveSplit("CASH");
      setAdvance(0);
      setAdvanceMethod("CASH");
      setDone(null);
    }
  }

  const splitSum = Object.values(split).reduce((a, b) => a + b, 0);
  const remaining = total - splitSum;
  // Tout est réglé par forfait prépayé : rien à encaisser.
  const coveredByCard = total === 0;
  const canValidate =
    !pending &&
    (coveredByCard ||
      (step === "cash" && received >= total) ||
      step === "mobile" ||
      (step === "mixed" && remaining === 0 && splitSum > 0) ||
      (step === "later" && !!cart.state.customer && advance < total));

  function submit() {
    if (!canValidate) return;
    const payLater = step === "later" && !coveredByCard;
    const payments = coveredByCard
      ? []
      : payLater
        ? advance > 0
          ? [
              {
                method: advanceMethod,
                amount: advance,
                amountReceived: advanceMethod === "CASH" ? advance : null,
              },
            ]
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
      services: state.lines.map((l) => (l.quantity > 1 ? `${l.name} ×${l.quantity}` : l.name)).join(" + "),
      stylists: [
        ...new Set(state.lines.map((l) => employees.find((e) => e.id === l.employeeId)?.firstName).filter(Boolean)),
      ].join(" / "),
    };
    startTransition(async () => {
      const res = await createSaleAction({
        customerId: state.customer?.id ?? null,
        appointmentId: state.appointmentId,
        items: state.lines.map((l) =>
          l.kind === "CARD"
            ? { cardPlanId: l.cardPlanId!, quantity: l.quantity }
            : {
                serviceId: l.serviceId!,
                quantity: l.quantity,
                employeeId: l.employeeId,
                customerCardId: l.customerCardId,
              },
        ),
        discount: toDiscountInput(state.discount),
        payments,
        payLater,
        note: null,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSummary(snapshot);
      setDone({
        ...res.data,
        methods: coveredByCard
          ? "Réglé par forfait prépayé"
          : payLater
            ? advance > 0
              ? `Acompte ${formatNumber(advance)} (${PAYMENT_METHOD_LABELS[advanceMethod]}) — paiera le reste plus tard`
              : "Paiera plus tard"
            : payments.map((p) => PAYMENT_METHOD_LABELS[p.method]).join(" + "),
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
                done.amountDue > 0 ? "bg-warning shadow-warning/25" : "bg-success shadow-success/25",
              )}
            >
              {done.amountDue > 0 ? <Hourglass className="size-10" /> : <Check className="size-10" strokeWidth={3} />}
            </span>
            <DialogTitle
              className={cn(
                "mt-5 text-sm font-bold tracking-[0.16em] uppercase",
                done.amountDue > 0 ? "text-warning" : "text-success",
              )}
            >
              {done.amountDue > 0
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
              <div className="mt-2 font-semibold">{done.methods}</div>
              <div className="text-muted-foreground mt-1 text-xs" data-testid="sale-number">
                {formatSaleNumber(done.number)}
              </div>
            </div>
            <div className="mt-6 grid w-full max-w-sm gap-2">
              <Button size="xl" variant="brand" onClick={() => onOpenChange(false)} autoFocus data-testid="new-sale">
                <ShoppingBag /> Nouvelle vente
              </Button>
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
                <span className="tabular text-foreground font-extrabold">
                  {formatNumber(total)} {currency}
                </span>
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="pb-5">
              {step === "method" && coveredByCard && (
                <div className="rounded-asym-sm bg-brand-soft/60 flex flex-col items-center gap-4 p-6 text-center">
                  <Ticket className="text-brand size-10" />
                  <p className="text-[15px] font-semibold">
                    Les prestations sont déjà payées par le forfait prépayé de la cliente.
                  </p>
                  <Button
                    size="xl"
                    variant="success"
                    className="w-full"
                    disabled={!canValidate}
                    onClick={submit}
                    data-testid="validate-card"
                  >
                    <Check /> {pending ? "Enregistrement…" : "Valider la séance"}
                  </Button>
                </div>
              )}
              {step === "method" && !coveredByCard && (
                <div className="grid grid-cols-2 gap-3">
                  {PAYMENT_METHODS.map((m) => {
                    const Icon = METHOD_ICONS[m];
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
                        <Icon
                          className={cn(
                            "size-8",
                            m === "WAVE"
                              ? "text-[#1dc8f2]"
                              : m === "ORANGE_MONEY"
                                ? "text-[#ff7900]"
                                : "text-foreground",
                          )}
                        />
                        {PAYMENT_METHOD_LABELS[m]}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setStep("mixed")}
                    className="rounded-asym-sm border-border bg-card hover:border-brand col-span-2 flex h-20 items-center justify-center gap-3 border-2 border-dashed text-lg font-extrabold tracking-wide uppercase transition active:scale-[0.98]"
                    data-testid="pay-MIXED"
                  >
                    <Split className="size-7" /> Paiement mixte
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
                        Choisissez d&apos;abord la cliente dans le panier : il faut savoir qui doit payer.
                      </p>
                    )}
                    <Amount label="Acompte versé maintenant" value={advance} currency={currency} highlight />
                    <Amount
                      label="Reste à payer plus tard"
                      value={Math.max(0, total - advance)}
                      currency={currency}
                      tone="muted"
                    />
                    {advance > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {PAYMENT_METHODS.map((m) => (
                          <button
                            key={m}
                            onClick={() => setAdvanceMethod(m)}
                            className={cn(
                              "h-9 rounded-full border px-3 text-sm font-semibold transition",
                              advanceMethod === m
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-card",
                            )}
                          >
                            {PAYMENT_METHOD_LABELS[m]}
                          </button>
                        ))}
                      </div>
                    )}
                    {advance >= total && (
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
                    <div className="mt-1 text-xl font-extrabold">{PAYMENT_METHOD_LABELS[method]}</div>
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
                        <span className="font-bold">{PAYMENT_METHOD_LABELS[m]}</span>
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
