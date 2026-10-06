"use client";
import { ArrowDownToLine, ArrowUpFromLine, Landmark, LockKeyhole, Pencil, Receipt } from "lucide-react";
import { useState } from "react";
import { ExpenseForm, type TillExpenseOptions } from "@/components/expenses/expense-dialogs";
import { DigitalPaymentsList, PaymentTotals, type RegisterPaymentsData } from "@/components/cash/register-payments";
import { Numpad } from "@/components/pos/numpad";
import { AmountEntry } from "@/components/shared/amount-entry";
import { Field } from "@/components/shared/field";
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
import { Input, Textarea } from "@/components/ui/input";
import { useServerAction } from "@/hooks/use-server-action";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "@/lib/domain/constants";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cashMovementAction, closeRegisterAction, correctOpeningFloatAction } from "@/server/actions/cash";

type Step = "choice" | "movement" | "expense";

const WITHDRAWAL_REASONS = ["Dépôt en banque", "Retrait du propriétaire", "Mise au coffre"];

/**
 * Entrée ou sortie d'espèces depuis la barre du tiroir. Pour une sortie, on demande d'abord s'il
 * s'agit d'une dépense (enregistrée dans Dépenses et payée avec la caisse) ou d'un simple retrait.
 */
export function CashMovementButton({
  type,
  currency,
  compact = false,
  expense,
}: {
  type: "IN" | "OUT";
  currency: string;
  /** Version courte pour la barre du tiroir en caisse. */
  compact?: boolean;
  /** Sortie : permet d'enregistrer une dépense payée avec la caisse. */
  expense?: TillExpenseOptions;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("movement");
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState("");
  const { pending, run } = useServerAction();
  const Icon = type === "IN" ? ArrowDownToLine : ArrowUpFromLine;
  const withChoice = type === "OUT" && !!expense;
  const label = type === "IN" ? "Entrée" : withChoice ? "Dépense / Retrait" : "Sortie";
  return (
    <>
      <Button
        variant="outline"
        size={compact ? "sm" : "default"}
        onClick={() => {
          setAmount(0);
          setDescription("");
          setStep(withChoice ? "choice" : "movement");
          setOpen(true);
        }}
        aria-label={type === "IN" ? "Entrée d'argent" : withChoice ? "Dépense ou retrait" : "Sortie d'argent"}
        data-testid={`cash-${type.toLowerCase()}`}
      >
        <Icon />
        {compact ? (
          <span className="hidden sm:inline">{label}</span>
        ) : type === "IN" ? (
          "Entrée d'argent"
        ) : (
          "Sortie d'argent"
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {step === "choice" && (
            <>
              <DialogHeader>
                <DialogTitle>Sortie d&apos;espèces</DialogTitle>
                <DialogDescription>De quoi s&apos;agit-il ?</DialogDescription>
              </DialogHeader>
              <DialogBody className="flex flex-col gap-3">
                <ChoiceButton
                  icon={Receipt}
                  title="Une dépense"
                  hint="Achat, facture, salaire payé en espèces. Elle est comptée dans les dépenses du salon."
                  onClick={() => setStep("expense")}
                  testId="out-expense"
                />
                <ChoiceButton
                  icon={Landmark}
                  title="Un retrait"
                  hint="Dépôt en banque, argent pris par le propriétaire, mise au coffre. Ce n'est pas une dépense."
                  onClick={() => setStep("movement")}
                  testId="out-withdrawal"
                />
              </DialogBody>
            </>
          )}
          {step === "expense" && expense && (
            <>
              <DialogHeader>
                <DialogTitle>Dépense en espèces</DialogTitle>
                <DialogDescription>
                  {expense.reserveAllowed
                    ? "Elle apparaît dans Dépenses. Payée avec le tiroir, le montant en est retiré ; payée avec la réserve, le tiroir ne change pas."
                    : "Elle apparaît dans Dépenses et le montant est retiré du tiroir."}
                </DialogDescription>
              </DialogHeader>
              <ExpenseForm
                categories={expense.categories}
                products={expense.products}
                today={expense.today}
                cashierMode
                reserveAllowed={expense.reserveAllowed}
                registerOpen
                drawerCash={expense.drawerCash}
                onDone={() => setOpen(false)}
              />
            </>
          )}
          {step === "movement" && (
            <>
              <DialogHeader>
                <DialogTitle>{type === "IN" ? "Entrée d'espèces" : "Retrait d'espèces"}</DialogTitle>
                <DialogDescription>
                  {type === "IN"
                    ? "Ex. appoint de monnaie, dépôt du propriétaire."
                    : "L'argent quitte le tiroir sans être une dépense du salon."}
                </DialogDescription>
              </DialogHeader>
              <DialogBody className="flex flex-col gap-4">
                <div className="rounded-asym-sm border-foreground border p-4">
                  <div className="kicker-muted">Montant</div>
                  <div className="tabular mt-1 text-3xl font-extrabold">
                    {formatNumber(amount)} <span className="text-base opacity-55">{currency}</span>
                  </div>
                </div>
                <Numpad value={amount} onChange={setAmount} />
                <Field label="Motif" htmlFor="mv-desc">
                  <Input
                    id="mv-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={200}
                  />
                </Field>
                {type === "OUT" && (
                  <div className="-mt-2 flex flex-wrap gap-2">
                    {WITHDRAWAL_REASONS.map((r) => (
                      <Button key={r} type="button" variant="secondary" size="sm" onClick={() => setDescription(r)}>
                        {r}
                      </Button>
                    ))}
                  </div>
                )}
              </DialogBody>
              <DialogFooter>
                <Button
                  size="lg"
                  disabled={pending || amount <= 0 || description.trim().length < 2}
                  onClick={() =>
                    run(() => cashMovementAction({ type, amount, description }), {
                      success: type === "IN" ? "Entrée enregistrée" : "Retrait enregistré",
                      onSuccess: () => setOpen(false),
                    })
                  }
                >
                  Enregistrer
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ChoiceButton({
  icon: Icon,
  title,
  hint,
  onClick,
  testId,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="rounded-asym-sm border-border bg-card hover:border-brand flex items-start gap-4 border-2 p-4 text-left transition active:scale-[0.98]"
    >
      <Icon className="mt-0.5 size-7 shrink-0" />
      <span>
        <span className="block text-lg font-extrabold">{title}</span>
        <span className="text-muted-foreground block text-sm">{hint}</span>
      </span>
    </button>
  );
}

export function CloseRegisterButton({
  expected,
  currency,
  noteRequired,
  compact = false,
  payments,
}: {
  expected: number;
  currency: string;
  noteRequired: boolean;
  compact?: boolean;
  /** Encaissements de la journée : Wave, OM et carte sont rappelés à la fermeture (hors tiroir). */
  payments?: RegisterPaymentsData;
}) {
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const { pending, run } = useServerAction();
  const variance = counted - expected;
  const needsNote = noteRequired && touched && variance !== 0;
  return (
    <>
      <Button
        variant="default"
        size={compact ? "sm" : "lg"}
        onClick={() => {
          setCounted(0);
          setTouched(false);
          setNote("");
          setOpen(true);
        }}
        aria-label="Fermer la caisse"
        data-testid="close-register"
      >
        <LockKeyhole /> {compact ? <span className="hidden sm:inline">Fermer</span> : "Fermer la caisse"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Fermeture de caisse</DialogTitle>
            <DialogDescription>Comptez les espèces du tiroir et saisissez le montant.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-3">
                <div className="rounded-asym-sm bg-muted/60 p-4">
                  <div className="kicker-muted">Caisse théorique</div>
                  <div className="tabular mt-1 text-2xl font-extrabold">
                    {formatNumber(expected)} <span className="text-sm opacity-55">{currency}</span>
                  </div>
                </div>
                <div className="rounded-asym-sm border-foreground border p-4">
                  <div className="kicker-muted">Montant compté</div>
                  <div className="tabular mt-1 text-2xl font-extrabold" data-testid="counted">
                    {formatNumber(counted)} <span className="text-sm opacity-55">{currency}</span>
                  </div>
                </div>
                <div
                  className={cn(
                    "rounded-asym-sm p-4",
                    !touched
                      ? "bg-muted/60"
                      : variance === 0
                        ? "bg-success-soft text-success"
                        : variance < 0
                          ? "bg-destructive-soft text-destructive"
                          : "bg-warning-soft text-warning",
                  )}
                >
                  <div className="text-[11px] font-bold tracking-[0.14em] uppercase">Écart</div>
                  <div className="tabular mt-1 text-2xl font-extrabold" data-testid="variance">
                    {touched
                      ? `${variance > 0 ? "+" : variance < 0 ? "−" : ""}${formatNumber(Math.abs(variance))}`
                      : "—"}{" "}
                    <span className="text-sm opacity-55">{currency}</span>
                  </div>
                </div>
              </div>
              <Numpad
                value={counted}
                onChange={(v) => {
                  setCounted(v);
                  setTouched(true);
                }}
              />
            </div>
            {payments && <OtherMethodsRecap payments={payments} currency={currency} />}
            {touched && variance !== 0 && (
              <Field
                label={noteRequired ? "Justification (obligatoire)" : "Justification (facultative)"}
                htmlFor="close-note"
                className="mt-4"
              >
                <Textarea
                  id="close-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. erreur de rendu de monnaie"
                />
              </Field>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              size="lg"
              disabled={pending || !touched || (needsNote && note.trim().length < 3)}
              onClick={() =>
                run(() => closeRegisterAction({ countedAmount: counted, note: note.trim() || null }), {
                  success: "Caisse fermée",
                  onSuccess: () => setOpen(false),
                })
              }
              data-testid="confirm-close"
            >
              Confirmer la fermeture
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Correction du fond de caisse après l'ouverture (gérant ou propriétaire). */
export function CorrectFloatButton({ openingFloat, currency }: { openingFloat: number; currency: string }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(openingFloat);
  const { pending, run } = useServerAction();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAmount(openingFloat);
          setOpen(true);
        }}
        className="text-foreground -m-1.5 p-1.5 font-bold underline decoration-dotted underline-offset-2"
        aria-label="Corriger le fond de caisse"
        data-testid="correct-float"
      >
        <Pencil className="inline size-3.5 align-[-2px] sm:mr-0.5 sm:size-3" />
        <span className="hidden sm:inline">Fond {formatNumber(openingFloat)}</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Corriger le fond de caisse</DialogTitle>
            <DialogDescription>
              Le montant saisi à l&apos;ouverture était de {formatNumber(openingFloat)} {currency}. La correction est
              enregistrée dans le journal d&apos;activité.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <AmountEntry
              label="Fond de caisse"
              value={amount}
              onChange={setAmount}
              currency={currency}
              testId="float-amount"
            />
          </DialogBody>
          <DialogFooter>
            <Button
              size="lg"
              disabled={pending || amount === openingFloat}
              onClick={() =>
                run(() => correctOpeningFloatAction({ openingFloat: amount }), {
                  success: "Fond de caisse corrigé",
                  onSuccess: () => setOpen(false),
                })
              }
              data-testid="save-float"
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Rappel, à la fermeture, de ce qui a été encaissé hors espèces : à vérifier sur les téléphones Wave / OM. */
function OtherMethodsRecap({ payments, currency }: { payments: RegisterPaymentsData; currency: string }) {
  const others = payments.byMethod.filter((r) => r.method !== "CASH" && r.amount !== 0);
  if (!others.length) return null;
  return (
    <div className="bg-muted/60 rounded-asym-sm mt-4 p-4" data-testid="close-other-methods">
      <div className="kicker-muted">Encaissé aussi aujourd&apos;hui (pas dans le tiroir)</div>
      <ul className="mt-2 flex flex-col gap-1 text-sm">
        {PAYMENT_METHODS.filter((m) => m !== "CASH").map((m) => {
          const row = others.find((r) => r.method === m);
          if (!row) return null;
          return (
            <li key={m} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 font-semibold">
                <PaymentMethodIcon method={m} className="size-4" />
                {PAYMENT_METHOD_LABELS[m]} ({row.count})
              </span>
              <span className="tabular font-bold">
                {formatNumber(row.amount)} <span className="text-xs opacity-55">{currency}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground mt-2 text-xs">
        Vérifiez ces montants sur les téléphones Wave et Orange Money.
      </p>
    </div>
  );
}

/** Bouton de la barre de caisse : ce qui a été encaissé aujourd'hui par Wave, Orange Money et carte. */
export function PaymentsTodayButton({
  payments,
  currency,
  tz,
}: {
  payments: RegisterPaymentsData;
  currency: string;
  tz: string;
}) {
  const [open, setOpen] = useState(false);
  const amount = (m: PaymentMethod) => payments.byMethod.find((r) => r.method === m)?.amount ?? 0;
  const card = amount("CARD");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-muted-foreground hover:text-foreground block max-w-full truncate text-left text-[11px] font-semibold underline-offset-2 hover:underline"
        data-testid="payments-today"
      >
        Wave {formatNumber(amount("WAVE"))} · OM {formatNumber(amount("ORANGE_MONEY"))}
        {card !== 0 ? ` · Carte ${formatNumber(card)}` : ""}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Encaissements de la journée</DialogTitle>
            <DialogDescription>
              Tous les moyens de paiement depuis l&apos;ouverture. Wave, Orange Money et carte ne passent pas par le
              tiroir.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <PaymentTotals data={payments} currency={currency} compact />
            <div>
              <div className="kicker-muted mb-1">Paiements Wave, Orange Money et carte</div>
              <DigitalPaymentsList data={payments} tz={tz} />
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}
