"use client";
import { HandCoins, Store } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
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
import { paySupplierAction } from "@/server/actions/stock";

export type ConsignmentItem = {
  productId: string | null;
  name: string;
  buyPrice: number;
  salePrice: number | null;
  stock: number;
  units: number;
  owed: number;
};

export type ConsignmentSupplier = {
  id: string;
  name: string;
  items: ConsignmentItem[];
  products: number;
  units: number;
  revenue: number;
  owed: number;
  paid: number;
  balance: number;
  lastPayoutAt: string | null;
};

/** Dépôt-vente : ce que le salon doit à chaque fournisseur, et son versement. */
export function ConsignmentPanel({
  suppliers,
  currency,
  tz,
  today,
  registerOpen,
  canManage,
}: {
  suppliers: ConsignmentSupplier[];
  currency: string;
  tz: string;
  today: string;
  registerOpen: boolean;
  canManage: boolean;
}) {
  const [paying, setPaying] = useState<ConsignmentSupplier | null>(null);
  if (suppliers.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Store}
          title="Aucun dépôt-vente"
          description="Cochez « Dépôt-vente » sur un produit : la part du fournisseur s'ajoutera ici à chaque vente."
        />
      </Card>
    );
  }
  const total = suppliers.reduce((a, s) => a + Math.max(0, s.balance), 0);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        À reverser au total :{" "}
        <span className="text-foreground font-bold">
          {formatNumber(total)} {currency}
        </span>
      </p>
      <div className="grid gap-4">
        {suppliers.map((s) => (
          <Card key={s.id} data-testid="supplier-balance" className="flex flex-col gap-3 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-extrabold">{s.name}</div>
                <div className="text-muted-foreground text-xs">
                  {s.products} produit{s.products > 1 ? "s" : ""} · {s.units} vendu{s.units > 1 ? "s" : ""} pour{" "}
                  {formatNumber(s.revenue)} {currency}
                </div>
              </div>
              <div className="text-right">
                <div className="tabular text-2xl font-black" data-testid="supplier-due">
                  {formatNumber(s.balance)}
                </div>
                <div className="text-muted-foreground text-xs">{currency} à reverser</div>
              </div>
            </div>
            <div className="-mx-1 overflow-x-auto px-1">
              <table className="w-full min-w-[420px] text-sm" data-testid="supplier-products">
                <thead>
                  <tr className="text-muted-foreground text-xs">
                    <th className="py-1.5 pr-2 text-left font-semibold">Produit</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Prix d&apos;achat</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Prix de vente</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Vendus</th>
                    <th className="py-1.5 pl-2 text-right font-semibold">Dû au fournisseur</th>
                  </tr>
                </thead>
                <tbody>
                  {s.items.map((it) => (
                    <tr key={it.productId ?? it.name} className="border-border border-t" data-testid="supplier-product">
                      <td className="py-1.5 pr-2 font-semibold">
                        {it.name}
                        {it.productId && (
                          <span className="text-muted-foreground block text-xs font-normal">
                            {formatNumber(it.stock)} en stock
                          </span>
                        )}
                      </td>
                      <td className="tabular px-2 py-1.5 text-right whitespace-nowrap">{formatNumber(it.buyPrice)}</td>
                      <td className="tabular px-2 py-1.5 text-right whitespace-nowrap">
                        {it.salePrice === null ? "—" : formatNumber(it.salePrice)}
                      </td>
                      <td className="tabular px-2 py-1.5 text-right">{formatNumber(it.units)}</td>
                      <td className="tabular py-1.5 pl-2 text-right font-bold whitespace-nowrap">
                        {formatNumber(it.owed)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-muted-foreground flex flex-wrap justify-between gap-2 text-xs">
              <span>
                Part gagnée {formatNumber(s.owed)} · déjà versé {formatNumber(s.paid)}
              </span>
              {s.lastPayoutAt && <span>Dernier versement le {formatDate(s.lastPayoutAt, "d MMM", tz)}</span>}
            </div>
            {canManage && s.balance > 0 && (
              <Button variant="outline" onClick={() => setPaying(s)} data-testid="pay-supplier">
                <HandCoins /> Payer le fournisseur
              </Button>
            )}
          </Card>
        ))}
      </div>
      {paying && (
        <PaySupplierDialog
          key={paying.id}
          supplier={paying}
          currency={currency}
          today={today}
          registerOpen={registerOpen}
          onClose={() => setPaying(null)}
        />
      )}
    </div>
  );
}

function PaySupplierDialog({
  supplier,
  currency,
  today,
  registerOpen,
  onClose,
}: {
  supplier: ConsignmentSupplier;
  currency: string;
  today: string;
  registerOpen: boolean;
  onClose: () => void;
}) {
  const { pending, run } = useServerAction();
  const [amount, setAmount] = useState(String(supplier.balance));
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const [fromRegister, setFromRegister] = useState(registerOpen);
  const value = Number(amount || 0);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Payer {supplier.name}</DialogTitle>
          <DialogDescription>
            Solde dû : {formatNumber(supplier.balance)} {currency}. Le versement est enregistré dans Dépenses.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  paySupplierAction({
                    supplierId: supplier.id,
                    amount: value,
                    paymentMethod: method,
                    paidFromRegister: method === "CASH" && fromRegister && registerOpen,
                    date: today,
                  }),
                { success: "Versement enregistré", onSuccess: onClose },
              );
            }}
          >
            <Field
              label={`Montant versé (${currency})`}
              htmlFor="s-amount"
              hint="Vous pouvez verser une partie seulement."
            >
              <Input
                id="s-amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                className="text-lg font-bold"
              />
            </Field>
            <Field label="Payé par">
              <Select value={method} onValueChange={(v) => setMethod(v as ExpensePaymentMethod)}>
                <SelectTrigger aria-label="Payé par">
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
              <label className="flex items-center justify-between gap-3 text-sm font-semibold">
                {registerOpen ? "Pris dans la caisse" : "Caisse fermée"}
                <Switch
                  checked={fromRegister && registerOpen}
                  disabled={!registerOpen}
                  onCheckedChange={setFromRegister}
                  aria-label="Pris dans la caisse"
                />
              </label>
            )}
            <Button
              type="submit"
              size="lg"
              disabled={pending || value <= 0 || value > supplier.balance}
              data-testid="save-supplier-payout"
            >
              {pending ? "Enregistrement…" : `Verser ${formatNumber(value)} ${currency}`}
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
