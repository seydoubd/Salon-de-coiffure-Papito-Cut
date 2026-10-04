"use client";
import { HandCoins, Printer, Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import { Field } from "@/components/shared/field";
import { Money } from "@/components/shared/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import {
  EXPENSE_PAYMENT_METHOD_LABELS,
  EXPENSE_PAYMENT_METHODS,
  type ExpensePaymentMethod,
} from "@/lib/domain/constants";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cancelAdvanceAction, giveAdvanceAction, payEmployeeAction } from "@/server/actions/employees";

type Balance = {
  commissionsAmount: number;
  tipsAmount: number;
  fixedAmount: number;
  advancesAmount: number;
  net: number;
};
type Advance = { id: string; amount: number; date: string; note: string | null; expenseId: string | null };
type Payout = {
  id: string;
  periodFrom: string;
  periodTo: string;
  netAmount: number;
  advancesAmount: number;
  carriedOver: number;
  createdAt: Date;
};

/** Paie d'un coiffeur : solde de la période, avances, bouton « Payer » et bulletins. */
export function PayrollPanel({
  employeeId,
  employeeName,
  from,
  to,
  today,
  balance,
  advances,
  payouts,
  registerOpen,
  currency,
}: {
  employeeId: string;
  employeeName: string;
  from: string;
  to: string;
  today: string;
  balance: Balance;
  advances: Advance[];
  payouts: Payout[];
  registerOpen: boolean;
  currency: string;
}) {
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  return (
    <Card className="p-5" data-testid="payroll-panel">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="kicker-muted">Paie de la période</div>
          <div className="mt-1 text-sm">
            {formatDate(from, "d MMM", "UTC")} au {formatDate(to, "d MMM yyyy", "UTC")}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setAdvanceOpen(true)} data-testid="give-advance">
            <Wallet /> Avance
          </Button>
          <Button
            variant="success"
            onClick={() => setPayOpen(true)}
            disabled={
              balance.commissionsAmount + balance.tipsAmount + balance.fixedAmount <= 0 && balance.advancesAmount <= 0
            }
            data-testid="pay-employee"
          >
            <HandCoins /> Payer
          </Button>
        </div>
      </div>

      <div className={cn("mt-4 grid gap-2", balance.tipsAmount ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
        <Line label="Commissions gagnées" amount={balance.commissionsAmount} currency={currency} />
        {balance.tipsAmount > 0 && (
          <Line label="Bonus des clients" amount={balance.tipsAmount} currency={currency} testId="payroll-tips" />
        )}
        <Line label="Fixe" amount={balance.fixedAmount} currency={currency} />
        <Line label="Avances à déduire" amount={-balance.advancesAmount} currency={currency} />
        {balance.net >= 0 ? (
          <Line label="Reste à payer" amount={balance.net} currency={currency} strong testId="payroll-net" />
        ) : (
          <Line label="Avance en trop" amount={-balance.net} currency={currency} warn testId="payroll-net" />
        )}
      </div>

      {advances.length > 0 && (
        <div className="mt-5">
          <div className="kicker-muted mb-2">Avances non déduites</div>
          <ul className="divide-border divide-y text-sm">
            {advances.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2" data-testid="advance-row">
                <span>
                  <span className="font-semibold">{formatDate(a.date, "d MMM", "UTC")}</span>
                  {a.note && <span className="text-muted-foreground"> · {a.note}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular font-bold">
                    {formatNumber(a.amount)} {currency}
                  </span>
                  {a.expenseId && <CancelAdvanceButton id={a.id} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {payouts.length > 0 && (
        <div className="mt-5">
          <div className="kicker-muted mb-2">Dernières paies</div>
          <ul className="divide-border divide-y text-sm">
            {payouts.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2"
                data-testid="payout-row"
              >
                <span>
                  <span className="font-semibold">
                    {formatDate(p.periodFrom, "d MMM", "UTC")} au {formatDate(p.periodTo, "d MMM yyyy", "UTC")}
                  </span>
                  <span className="text-muted-foreground"> · payé le {formatDate(p.createdAt, "d MMM")}</span>
                  {p.carriedOver > 0 && <span className="text-warning"> · {formatNumber(p.carriedOver)} reportés</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular font-bold">
                    {formatNumber(p.netAmount)} {currency}
                  </span>
                  <Button asChild size="sm" variant="outline">
                    <a href={`/paie/${p.id}?print=1`} target="_blank" rel="noopener">
                      <Printer /> Reçu
                    </a>
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AdvanceDialog
        open={advanceOpen}
        onOpenChange={setAdvanceOpen}
        employeeId={employeeId}
        employeeName={employeeName}
        today={today}
        registerOpen={registerOpen}
      />
      <PayDialog
        open={payOpen}
        onOpenChange={setPayOpen}
        employeeId={employeeId}
        employeeName={employeeName}
        from={from}
        to={to}
        balance={balance}
        registerOpen={registerOpen}
        currency={currency}
      />
    </Card>
  );
}

function Line({
  label,
  amount,
  currency,
  strong,
  warn,
  testId,
}: {
  label: string;
  amount: number;
  currency: string;
  strong?: boolean;
  /** Avances supérieures à ce qui est dû : reportées sur la paie suivante. */
  warn?: boolean;
  testId?: string;
}) {
  return (
    <div className={cn("rounded-asym-sm p-3", strong ? "bg-success-soft" : warn ? "bg-warning-soft" : "bg-muted/60")}>
      <div className="kicker-muted">{label}</div>
      <div data-testid={testId}>
        <Money
          amount={amount}
          currency={currency}
          className={cn("mt-1 block", strong ? "text-success text-xl" : warn ? "text-warning text-xl" : "text-lg")}
        />
      </div>
    </div>
  );
}

function MethodPicker({
  method,
  onMethod,
  fromRegister,
  onFromRegister,
  registerOpen,
}: {
  method: ExpensePaymentMethod;
  onMethod: (m: ExpensePaymentMethod) => void;
  fromRegister: boolean;
  onFromRegister: (v: boolean) => void;
  registerOpen: boolean;
}) {
  return (
    <>
      <Field label="Moyen de paiement">
        <Select value={method} onValueChange={(v) => onMethod(v as ExpensePaymentMethod)}>
          <SelectTrigger aria-label="Moyen de paiement">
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
      {method === "CASH" && (
        <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
          <span>
            <span className="block text-sm font-semibold">Sortie de la caisse</span>
            <span className="text-muted-foreground block text-sm">
              {registerOpen ? "Les espèces sont retirées de la caisse ouverte." : "La caisse est fermée."}
            </span>
          </span>
          <Switch checked={fromRegister && registerOpen} disabled={!registerOpen} onCheckedChange={onFromRegister} />
        </label>
      )}
    </>
  );
}

function AdvanceDialog({
  open,
  onOpenChange,
  employeeId,
  employeeName,
  today,
  registerOpen,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  employeeId: string;
  employeeName: string;
  today: string;
  registerOpen: boolean;
}) {
  const { pending, run } = useServerAction();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const [fromRegister, setFromRegister] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                giveAdvanceAction({
                  employeeId,
                  amount: Number(amount),
                  date,
                  note: note || null,
                  paymentMethod: method,
                  paidFromRegister: method === "CASH" && fromRegister && registerOpen,
                }),
              {
                success: "Avance enregistrée",
                onSuccess: () => {
                  setAmount("");
                  setNote("");
                  onOpenChange(false);
                },
                onError: (r) => setErrors(r.fieldErrors ?? {}),
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>Avance à {employeeName}</DialogTitle>
            <DialogDescription>Enregistrée en dépense « Salaires » et déduite de sa prochaine paie.</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Montant (FCFA)" htmlFor="adv-amount" error={errors.amount}>
                <Input
                  id="adv-amount"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                  autoFocus
                />
              </Field>
              <Field label="Date" htmlFor="adv-date" error={errors.date}>
                <Input id="adv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Note (facultatif)" htmlFor="adv-note">
              <Input id="adv-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
            </Field>
            <MethodPicker
              method={method}
              onMethod={setMethod}
              fromRegister={fromRegister}
              onFromRegister={setFromRegister}
              registerOpen={registerOpen}
            />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="brand" disabled={pending || !(Number(amount) > 0)}>
              {pending ? "Enregistrement…" : "Donner l'avance"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({
  open,
  onOpenChange,
  employeeId,
  employeeName,
  from,
  to,
  balance,
  registerOpen,
  currency,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  employeeId: string;
  employeeName: string;
  from: string;
  to: string;
  balance: Balance;
  registerOpen: boolean;
  currency: string;
}) {
  const { pending, run } = useServerAction();
  const [fixed, setFixed] = useState(String(balance.fixedAmount));
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const [fromRegister, setFromRegister] = useState(true);
  const [paid, setPaid] = useState<{ id: string; net: number } | null>(null);
  const due = balance.commissionsAmount + balance.tipsAmount + Number(fixed || 0) - balance.advancesAmount;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setPaid(null);
      }}
    >
      <DialogContent>
        {paid ? (
          <>
            <DialogHeader>
              <DialogTitle>{employeeName} est payé</DialogTitle>
              <DialogDescription>La paie est enregistrée en dépense « Salaires ».</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Money amount={paid.net} currency={currency} className="block text-center text-4xl" />
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Fermer
              </Button>
              <Button asChild variant="brand">
                <a href={`/paie/${paid.id}?print=1`} target="_blank" rel="noopener" data-testid="payslip-link">
                  <Printer /> Imprimer le reçu
                </a>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Payer {employeeName}</DialogTitle>
              <DialogDescription>
                Du {formatDate(from, "d MMM", "UTC")} au {formatDate(to, "d MMM yyyy", "UTC")}. Changez la période en
                haut de la page si besoin.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <div className="rounded-asym-sm bg-muted/60 flex flex-col gap-1.5 p-4 text-sm">
                <Row label="Commissions gagnées" value={balance.commissionsAmount} currency={currency} />
                {balance.tipsAmount > 0 && (
                  <Row label="Bonus des clients" value={balance.tipsAmount} currency={currency} />
                )}
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="pay-fixed">Fixe</label>
                  <Input
                    id="pay-fixed"
                    inputMode="numeric"
                    className="h-9 w-32 text-right"
                    value={fixed}
                    onChange={(e) => setFixed(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <Row label="Avances déjà données" value={-balance.advancesAmount} currency={currency} />
                <div className="border-border mt-1 border-t pt-2">
                  <Row label="Net à verser" value={Math.max(0, due)} currency={currency} strong />
                </div>
                {due < 0 && (
                  <p className="text-warning mt-1 font-semibold">
                    Les avances dépassent ce qui est dû : {formatNumber(-due)} {currency} seront reportés sur la
                    prochaine paie.
                  </p>
                )}
              </div>
              {due > 0 && (
                <MethodPicker
                  method={method}
                  onMethod={setMethod}
                  fromRegister={fromRegister}
                  onFromRegister={setFromRegister}
                  registerOpen={registerOpen}
                />
              )}
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Annuler
              </Button>
              <Button
                variant="success"
                disabled={pending}
                data-testid="confirm-pay"
                onClick={() =>
                  run(
                    () =>
                      payEmployeeAction({
                        employeeId,
                        from,
                        to,
                        fixedAmount: Number(fixed || 0),
                        paymentMethod: method,
                        paidFromRegister: method === "CASH" && fromRegister && registerOpen,
                      }),
                    { success: "Paie enregistrée", onSuccess: setPaid },
                  )
                }
              >
                {pending ? "Paiement…" : "Confirmer la paie"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, currency, strong }: { label: string; value: number; currency: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", strong && "text-base font-extrabold")}>
      <span>{label}</span>
      <span className="tabular font-bold">
        {formatNumber(value)} {currency}
      </span>
    </div>
  );
}

function CancelAdvanceButton({ id }: { id: string }) {
  const { pending, run } = useServerAction();
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <Button
      size="sm"
      variant="destructive"
      disabled={pending}
      onClick={() => run(() => cancelAdvanceAction({ id, reason: "Avance annulée" }), { success: "Avance annulée" })}
    >
      Annuler l&apos;avance
    </Button>
  ) : (
    <Button size="icon-sm" variant="ghost" aria-label="Annuler l'avance" onClick={() => setConfirm(true)}>
      <Trash2 />
    </Button>
  );
}
