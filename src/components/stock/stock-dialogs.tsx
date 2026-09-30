"use client";
import { useState } from "react";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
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
  STOCK_ADJUST_LABELS,
  STOCK_ADJUST_MODES,
  type ExpensePaymentMethod,
  type StockAdjustMode,
} from "@/lib/domain/constants";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { adjustStockAction, receiveStockAction } from "@/server/actions/stock";

export type StockProduct = {
  id: string;
  name: string;
  stockQuantity: number;
  purchasePrice: number;
  /** Dépôt-vente : pas de dépense à la réception. */
  consignment: boolean;
  supplierName: string | null;
};

const digits = (v: string) => Number(v.replace(/\D/g, "") || 0);

/** Réception de marchandise : quantité, prix d'achat, fournisseur, et dépense en une fois. */
export function ReceiveDialog({
  open,
  onOpenChange,
  products,
  product: fixed,
  today,
  registerOpen,
  currency,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  products: StockProduct[];
  /** Produit déjà choisi (depuis sa ligne). */
  product?: StockProduct | null;
  today: string;
  registerOpen: boolean;
  currency: string;
}) {
  const { pending, run } = useServerAction();
  const [productId, setProductId] = useState(fixed?.id ?? "");
  const product = products.find((p) => p.id === productId) ?? fixed ?? null;
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState(fixed?.purchasePrice ? String(fixed.purchasePrice) : "");
  const [supplier, setSupplier] = useState(fixed?.supplierName ?? "");
  const consignment = !!product?.consignment;
  // Tout achat payé est une dépense du salon ; le dépôt-vente se paie à la vente.
  const asExpense = !consignment && digits(unitCost) > 0;
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const [fromRegister, setFromRegister] = useState(registerOpen);
  const total = digits(quantity) * digits(unitCost);

  function pick(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p?.purchasePrice) setUnitCost(String(p.purchasePrice));
    if (p?.supplierName) setSupplier(p.supplierName);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Réception de marchandise</DialogTitle>
          <DialogDescription>
            {product ? `En stock : ${product.stockQuantity}` : "Choisissez le produit reçu."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!product) return;
              run(
                () =>
                  receiveStockAction({
                    productId: product.id,
                    quantity: digits(quantity),
                    unitCost: digits(unitCost),
                    supplier,
                    paymentMethod: method,
                    paidFromRegister: method === "CASH" && fromRegister && registerOpen,
                    date: today,
                  }),
                { success: "Réception enregistrée", onSuccess: () => onOpenChange(false) },
              );
            }}
          >
            {!fixed && (
              <Field label="Produit">
                <Select value={productId} onValueChange={pick}>
                  <SelectTrigger aria-label="Produit">
                    <SelectValue placeholder="Choisir…" />
                  </SelectTrigger>
                  <SelectContent>
                    {products.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-4">
              <Field label="Quantité reçue" htmlFor="r-qty">
                <Input
                  id="r-qty"
                  inputMode="numeric"
                  autoFocus={!!fixed}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
              {!consignment && (
                <Field label={`Prix d'achat (${currency})`} htmlFor="r-cost" hint="Par unité">
                  <Input
                    id="r-cost"
                    inputMode="numeric"
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value.replace(/\D/g, ""))}
                  />
                </Field>
              )}
            </div>
            <Field label="Fournisseur (facultatif)" htmlFor="r-supplier">
              <Input id="r-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
            </Field>
            <p className="bg-muted rounded-[10px] p-3 text-sm" data-testid="reception-expense-note">
              {consignment
                ? "Dépôt-vente : aucune dépense maintenant. La part du fournisseur s'ajoute à chaque vente."
                : total > 0
                  ? `${formatNumber(total)} ${currency} seront enregistrés dans Dépenses (Produits).`
                  : "Sans prix d'achat, aucune dépense n'est enregistrée (échantillon, cadeau…)."}
            </p>
            {asExpense && (
              <div className="grid gap-4 sm:grid-cols-2">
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
                  <label className="flex items-center justify-between gap-3 pt-6 text-sm font-semibold">
                    {registerOpen ? "Pris dans la caisse" : "Caisse fermée"}
                    <Switch
                      checked={fromRegister && registerOpen}
                      disabled={!registerOpen}
                      onCheckedChange={setFromRegister}
                      aria-label="Pris dans la caisse"
                    />
                  </label>
                )}
              </div>
            )}
            <Button
              type="submit"
              size="lg"
              disabled={pending || !product || digits(quantity) <= 0}
              data-testid="save-reception"
            >
              {pending ? "Enregistrement…" : `Ajouter ${digits(quantity) || ""} au stock`}
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Perte, usage au salon ou inventaire compté. */
export function AdjustDialog({
  open,
  onOpenChange,
  product,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  product: StockProduct;
}) {
  const { pending, run } = useServerAction();
  const [mode, setMode] = useState<StockAdjustMode>("LOSS");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const q = digits(quantity);
  const after = mode === "COUNT" ? q : product.stockQuantity - q;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ajuster « {product.name} »</DialogTitle>
          <DialogDescription>En stock : {product.stockQuantity}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => adjustStockAction({ productId: product.id, mode, quantity: q, note }), {
                success: "Stock ajusté",
                onSuccess: () => onOpenChange(false),
              });
            }}
          >
            <div className="grid gap-2" role="radiogroup" aria-label="Type d'ajustement">
              {STOCK_ADJUST_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "rounded-[10px] border px-4 py-3 text-left text-sm font-semibold transition",
                    mode === m ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted",
                  )}
                >
                  {STOCK_ADJUST_LABELS[m]}
                </button>
              ))}
            </div>
            <Field
              label={mode === "COUNT" ? "Quantité comptée en rayon" : "Quantité retirée"}
              htmlFor="a-qty"
              hint={quantity ? `Après : ${after}` : undefined}
            >
              <Input
                id="a-qty"
                inputMode="numeric"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="Motif (facultatif)" htmlFor="a-note">
              <Input
                id="a-note"
                placeholder={mode === "LOSS" ? "Ex. bouteille cassée, périmé" : undefined}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <Button type="submit" size="lg" disabled={pending || quantity === ""} data-testid="save-adjust">
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
