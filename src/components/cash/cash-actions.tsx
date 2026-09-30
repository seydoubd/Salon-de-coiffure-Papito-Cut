"use client";
import { ArrowDownToLine, ArrowUpFromLine, LockKeyhole, Pencil } from "lucide-react";
import { useState } from "react";
import { Numpad } from "@/components/pos/numpad";
import { AmountEntry } from "@/components/shared/amount-entry";
import { Field } from "@/components/shared/field";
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
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cashMovementAction, closeRegisterAction, correctOpeningFloatAction } from "@/server/actions/cash";

export function CashMovementButton({
  type,
  currency,
  compact = false,
}: {
  type: "IN" | "OUT";
  currency: string;
  /** Version courte pour la barre du tiroir en caisse. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState("");
  const { pending, run } = useServerAction();
  const Icon = type === "IN" ? ArrowDownToLine : ArrowUpFromLine;
  return (
    <>
      <Button
        variant="outline"
        size={compact ? "sm" : "default"}
        onClick={() => {
          setAmount(0);
          setDescription("");
          setOpen(true);
        }}
        aria-label={type === "IN" ? "Entrée d'argent" : "Sortie d'argent"}
        data-testid={`cash-${type.toLowerCase()}`}
      >
        <Icon />
        {compact ? (
          <span className="hidden sm:inline">{type === "IN" ? "Entrée" : "Sortie"}</span>
        ) : type === "IN" ? (
          "Entrée d'argent"
        ) : (
          "Sortie d'argent"
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{type === "IN" ? "Entrée d'espèces" : "Sortie d'espèces"}</DialogTitle>
            <DialogDescription>
              {type === "IN"
                ? "Ex. appoint de monnaie, dépôt du propriétaire."
                : "Ex. retrait pour la banque, achat urgent."}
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
          </DialogBody>
          <DialogFooter>
            <Button
              size="lg"
              disabled={pending || amount <= 0 || description.trim().length < 2}
              onClick={() =>
                run(() => cashMovementAction({ type, amount, description }), {
                  success: "Mouvement enregistré",
                  onSuccess: () => setOpen(false),
                })
              }
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CloseRegisterButton({
  expected,
  currency,
  noteRequired,
  compact = false,
}: {
  expected: number;
  currency: string;
  noteRequired: boolean;
  compact?: boolean;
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
