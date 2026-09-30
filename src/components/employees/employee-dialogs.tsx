"use client";
import { HandCoins, PencilLine, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/shared/field";
import { Money } from "@/components/shared/money";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerAction } from "@/hooks/use-server-action";
import {
  EXPENSE_PAYMENT_METHOD_LABELS,
  EXPENSE_PAYMENT_METHODS,
  type ExpensePaymentMethod,
} from "@/lib/domain/constants";
import type { EmployeeInput } from "@/lib/validators/employees";
import { payCommissionsAction } from "@/server/actions/employees";
import { EmployeeForm } from "./employee-form";

export function NewEmployeeButton({ canEditCompensation }: { canEditCompensation: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <Button variant="brand" onClick={() => setOpen(true)}>
        <UserPlus /> Nouveau coiffeur
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau coiffeur</DialogTitle>
            <DialogDescription>Il apparaîtra immédiatement dans la caisse et le planning.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-6">
            <EmployeeForm
              canEditCompensation={canEditCompensation}
              onSaved={(e) => {
                setOpen(false);
                router.push(`/coiffeurs/${e.id}`);
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditEmployeeButton({
  id,
  values,
  canEditCompensation,
}: {
  id: string;
  values: EmployeeInput;
  canEditCompensation: boolean;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PencilLine /> Modifier
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier la fiche</DialogTitle>
          </DialogHeader>
          <DialogBody className="pb-6">
            <EmployeeForm
              employeeId={id}
              defaultValues={values}
              canEditCompensation={canEditCompensation}
              onSaved={() => {
                setOpen(false);
                router.refresh();
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Règlement des commissions en attente sur une période : crée une dépense « Salaires ». */
export function PayCommissionsButton({
  employeeId,
  employeeName,
  pending: pendingAmount,
  from,
  to,
  currency,
}: {
  employeeId: string;
  employeeName: string;
  pending: number;
  from: string;
  to: string;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState({ from, to });
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const { pending, run } = useServerAction();
  return (
    <>
      <Button variant="success" onClick={() => setOpen(true)} disabled={pendingAmount <= 0}>
        <HandCoins /> Payer les commissions
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Payer {employeeName}</DialogTitle>
            <DialogDescription>
              Toutes les commissions en attente de la période seront marquées payées et une dépense « Salaires » sera
              créée.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <div className="rounded-asym-sm bg-muted p-4">
              <div className="kicker-muted">En attente sur la période affichée</div>
              <Money amount={pendingAmount} currency={currency} className="mt-2 block text-2xl" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Du" htmlFor="pc-from">
                <Input
                  id="pc-from"
                  type="date"
                  value={range.from}
                  onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
                />
              </Field>
              <Field label="Au (inclus)" htmlFor="pc-to">
                <Input
                  id="pc-to"
                  type="date"
                  value={range.to}
                  onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
                />
              </Field>
            </div>
            <Field
              label="Moyen de paiement"
              hint={method === "CASH" ? "Le montant sortira de la caisse ouverte." : undefined}
            >
              <Select value={method} onValueChange={(v) => setMethod(v as ExpensePaymentMethod)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPENSE_PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {EXPENSE_PAYMENT_METHOD_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button
              variant="success"
              disabled={pending || !range.from || !range.to}
              onClick={() =>
                run(() => payCommissionsAction({ employeeId, from: range.from, to: range.to, paymentMethod: method }), {
                  success: "Commissions payées",
                  onSuccess: () => setOpen(false),
                })
              }
            >
              {pending ? "Paiement…" : "Confirmer le paiement"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
