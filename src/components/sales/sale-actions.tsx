"use client";
import { Ban, HandCoins, PencilLine, Undo2 } from "lucide-react";
import { useState } from "react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerAction } from "@/hooks/use-server-action";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "@/lib/domain/constants";
import { formatNumber } from "@/lib/format";
import { cancelSaleAction, correctSaleAction, refundSaleAction, settleSaleDueAction } from "@/server/actions/sales";

export function CancelSaleButton({
  saleId,
  total,
  currency,
  needsPin = false,
}: {
  saleId: string;
  total: number;
  currency: string;
  /** Caissier : le propriétaire ou le gérant tape son code PIN. */
  needsPin?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const { pending, run } = useServerAction();
  return (
    <>
      <Button variant="outline" className="text-destructive" onClick={() => setOpen(true)}>
        <Ban /> Annuler la vente
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annuler cette vente ?</DialogTitle>
            <DialogDescription>
              La vente de {formatNumber(total)} {currency} restera visible avec le statut « Annulée ». Le chiffre
              d&apos;affaires, les commissions et la caisse (part en espèces) seront corrigés automatiquement.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Motif (obligatoire)" htmlFor="cancel-reason">
              <Textarea
                id="cancel-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex. erreur de saisie"
              />
            </Field>
            {needsPin && <PinField value={pin} onChange={setPin} />}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Retour
            </Button>
            <Button
              variant="destructive"
              disabled={pending || reason.trim().length < 3 || (needsPin && pin.length < 4)}
              onClick={() =>
                run(() => cancelSaleAction({ saleId, reason, approvalPin: needsPin ? pin : null }), {
                  success: "Vente annulée",
                  onSuccess: () => setOpen(false),
                  onError: () => setPin(""),
                })
              }
            >
              Confirmer l&apos;annulation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function RefundSaleButton({
  saleId,
  refundable,
  currency,
  needsPin = false,
}: {
  saleId: string;
  refundable: number;
  currency: string;
  needsPin?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [amount, setAmount] = useState(String(refundable));
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reason, setReason] = useState("");
  const { pending, run } = useServerAction();
  const value = Number(amount) || 0;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setAmount(String(refundable));
          setOpen(true);
        }}
      >
        <Undo2 /> Rembourser
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remboursement</DialogTitle>
            <DialogDescription>
              Remboursable : {formatNumber(refundable)} {currency}. Un remboursement en espèces sort de la caisse
              ouverte.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Field
              label={`Montant (${currency})`}
              htmlFor="refund-amount"
              error={value > refundable ? "Montant supérieur au remboursable" : undefined}
            >
              <Input
                id="refund-amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="Rembourser par">
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Motif (obligatoire)" htmlFor="refund-reason">
              <Textarea id="refund-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            {needsPin && <PinField value={pin} onChange={setPin} />}
          </DialogBody>
          <DialogFooter>
            <Button
              disabled={
                pending || value <= 0 || value > refundable || reason.trim().length < 3 || (needsPin && pin.length < 4)
              }
              onClick={() =>
                run(
                  () => refundSaleAction({ saleId, amount: value, method, reason, approvalPin: needsPin ? pin : null }),
                  { success: "Remboursement enregistré", onSuccess: () => setOpen(false), onError: () => setPin("") },
                )
              }
            >
              Rembourser {formatNumber(value)} {currency}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CorrectSaleButton({
  saleId,
  items,
  employees,
}: {
  saleId: string;
  items: { id: string; name: string; employeeId: string | null }[];
  employees: { id: string; firstName: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [assign, setAssign] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((i) => [i.id, i.employeeId ?? "__none"])),
  );
  const [reason, setReason] = useState("");
  const { pending, run } = useServerAction();
  const changes = items
    .filter((i) => (assign[i.id] === "__none" ? null : assign[i.id]) !== i.employeeId)
    .map((i) => ({ saleItemId: i.id, employeeId: assign[i.id] === "__none" ? null : assign[i.id] }));
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PencilLine /> Corriger
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Corriger l&apos;attribution</DialogTitle>
            <DialogDescription>
              Les montants ne changent pas. Le CA et les commissions sont transférés au bon coiffeur.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {items.map((i) => (
              <Field key={i.id} label={i.name}>
                <Select value={assign[i.id]} onValueChange={(v) => setAssign((a) => ({ ...a, [i.id]: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">Non attribué</SelectItem>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.firstName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ))}
            <Field label="Motif (obligatoire)" htmlFor="correct-reason">
              <Textarea id="correct-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              disabled={pending || changes.length === 0 || reason.trim().length < 3}
              onClick={() =>
                run(() => correctSaleAction({ saleId, items: changes, reason }), {
                  success: "Vente corrigée",
                  onSuccess: () => setOpen(false),
                })
              }
            >
              Enregistrer la correction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Code PIN du propriétaire ou du gérant, demandé à un caissier. */
function PinField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field
      label="Code PIN du gérant"
      htmlFor="sale-pin"
      hint="Le propriétaire ou le gérant tape son code. C'est noté dans le journal."
    >
      <Input
        id="sale-pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        data-testid="sale-pin"
      />
    </Field>
  );
}

/** Encaisse tout ou partie du reste à payer d'une vente « payer plus tard ». */
export function SettleDueButton({ saleId, due, currency }: { saleId: string; due: number; currency: string }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const { pending, run } = useServerAction();
  const value = Number(amount) || 0;
  return (
    <>
      <Button
        variant="brand"
        onClick={() => {
          setAmount(String(due));
          setOpen(true);
        }}
      >
        <HandCoins /> Encaisser le reste
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Encaisser le reste</DialogTitle>
            <DialogDescription>
              Reste à payer : {formatNumber(due)} {currency}. La vente passe en « Payée » quand tout est réglé.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Field
              label={`Montant reçu (${currency})`}
              htmlFor="settle-amount"
              error={value > due ? "Montant supérieur au reste à payer" : undefined}
            >
              <Input
                id="settle-amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                className="text-lg font-bold"
              />
            </Field>
            <Field label="Payé par">
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {method !== "CASH" && method !== "CARD" && (
              <Field label="Référence de transaction (facultatif)" htmlFor="settle-ref">
                <Input id="settle-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="success"
              disabled={pending || value <= 0 || value > due}
              onClick={() =>
                run(
                  () =>
                    settleSaleDueAction({
                      saleId,
                      method,
                      amount: value,
                      amountReceived: method === "CASH" ? value : null,
                      reference: reference || null,
                    }),
                  {
                    success: value === due ? "Vente soldée" : "Paiement enregistré",
                    onSuccess: () => setOpen(false),
                  },
                )
              }
            >
              Encaisser {formatNumber(value)} {currency}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
