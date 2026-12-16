"use client";
import { Paperclip, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useOffline } from "@/components/layout/offline-sync";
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
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import {
  EXPENSE_PAYMENT_METHOD_LABELS,
  EXPENSE_PAYMENT_METHODS,
  type ExpensePaymentMethod,
} from "@/lib/domain/constants";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES } from "@/lib/validators/expenses";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { createExpenseAction, deleteExpenseAction } from "@/server/actions/expenses";

export type ExpenseCategoryOption = { id: string; name: string; code: string };
export type ExpenseProductOption = { id: string; name: string; stockQuantity: number };
/** Dépense saisie depuis la caisse (bouton Sortie). */
export type TillExpenseOptions = {
  categories: ExpenseCategoryOption[];
  products: ExpenseProductOption[];
  today: string;
  reserveAllowed: boolean;
  drawerCash: number;
};

/** Catégorie des achats de marchandise (reliée au stock). */
const isProductsCategory = (c: ExpenseCategoryOption | undefined) =>
  !!c && (c.code === "PRODUCTS" || c.name.toLowerCase() === "produits");

/** Réduit une photo de justificatif (JPEG, 1600 px max) pour l'envoyer rapidement. */
async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 600_000) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  if (!blob || blob.size >= file.size) return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

export function NewExpenseButton({
  categories,
  products,
  today,
  cashierMode,
  registerOpen,
  drawerCash,
}: {
  categories: ExpenseCategoryOption[];
  products: ExpenseProductOption[];
  today: string;
  /** Caissier : dépense payée en espèces depuis la caisse uniquement. */
  cashierMode: boolean;
  registerOpen: boolean;
  /** Espèces attendues dans le tiroir ouvert. */
  drawerCash?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="brand" onClick={() => setOpen(true)}>
        <Plus /> Nouvelle dépense
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvelle dépense</DialogTitle>
            <DialogDescription>
              {cashierMode
                ? "Payée en espèces avec l'argent de la caisse."
                : "Ajoutez une photo du reçu si vous en avez une."}
            </DialogDescription>
          </DialogHeader>
          {open && (
            <ExpenseForm
              categories={categories}
              products={products}
              today={today}
              cashierMode={cashierMode}
              cashOnly={cashierMode}
              reserveAllowed={!cashierMode}
              registerOpen={registerOpen}
              drawerCash={drawerCash}
              onDone={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export type MoneySource = "DRAWER" | "RESERVE";

export function ExpenseForm({
  categories,
  products,
  today,
  cashierMode,
  cashOnly = cashierMode,
  reserveAllowed,
  registerOpen,
  drawerCash,
  onDone,
}: {
  categories: ExpenseCategoryOption[];
  products: ExpenseProductOption[];
  today: string;
  /** Caissier : dépense du jour, payée avec le tiroir. */
  cashierMode: boolean;
  /** Dépense en espèces uniquement (saisie depuis la caisse). */
  cashOnly?: boolean;
  /** Le gérant et le propriétaire peuvent payer avec l'argent gardé des jours précédents. */
  reserveAllowed: boolean;
  registerOpen: boolean;
  drawerCash?: number;
  onDone: () => void;
}) {
  const { pending, run } = useServerAction();
  const offline = useOffline();
  const fileRef = useRef<HTMLInputElement>(null);
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const [source, setSource] = useState<MoneySource>(registerOpen || !reserveAllowed ? "DRAWER" : "RESERVE");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toStock, setToStock] = useState(false);
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const stockable = isProductsCategory(categories.find((c) => c.id === categoryId)) && products.length > 0;
  const withStock = stockable && toStock;
  const qty = Number(quantity || 0);
  const unitCost = qty > 0 ? Math.round(Number(amount || 0) / qty) : 0;

  // Dépense oubliée saisie à une date passée : l'argent est déjà sorti, le tiroir du jour n'est pas touché.
  const backdated = date < today;
  const paidFromRegister = !backdated && method === "CASH" && (!reserveAllowed || source === "DRAWER");
  const drawerShort = paidFromRegister && drawerCash !== undefined && Number(amount || 0) > drawerCash;

  async function pickFile(f: File | undefined) {
    if (!f) return;
    if (!ATTACHMENT_TYPES.includes(f.type)) {
      toast.error("Format non accepté : JPG, PNG, WebP ou PDF.");
      return;
    }
    const ready = await compressImage(f);
    if (ready.size > ATTACHMENT_MAX_BYTES) {
      toast.error("Fichier trop volumineux (3 Mo maximum).");
      return;
    }
    setFile(ready);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const form = new FormData();
    form.set("categoryId", categoryId);
    form.set("amount", amount);
    form.set("date", date);
    form.set("description", description);
    form.set("paymentMethod", method);
    form.set("paidFromRegister", String(paidFromRegister));
    if (withStock) {
      form.set("stockProductId", productId);
      form.set("stockQuantity", quantity);
    }
    if (file) form.set("attachment", file);
    const category = categories.find((c) => c.id === categoryId);
    // Coupure internet : la dépense est gardée sur l'appareil (sans justificatif) et envoyée plus tard.
    const keepOffline = () => {
      if (!categoryId || !(Number(amount) > 0)) {
        toast.error("Indiquez la catégorie et le montant.");
        return;
      }
      offline.save({
        kind: "expense",
        payload: {
          categoryId,
          amount: Number(amount),
          date,
          description: description || null,
          paymentMethod: method,
          paidFromRegister,
          stock: withStock ? { productId, quantity: Number(quantity) } : null,
        },
        label: description || category?.name || "Dépense",
        amount: Number(amount),
      });
      toast.warning(
        file
          ? "Pas d'internet : dépense gardée sur l'appareil. Ajoutez le justificatif après l'envoi."
          : "Pas d'internet : dépense gardée sur l'appareil, envoyée au retour de la connexion.",
      );
      onDone();
    };
    if (!navigator.onLine) return keepOffline();
    run(() => createExpenseAction(form), {
      success: "Dépense enregistrée",
      onSuccess: onDone,
      onError: (r) => setErrors(r.fieldErrors ?? {}),
      onOffline: keepOffline,
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <DialogBody className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Montant (FCFA)" htmlFor="x-amount" error={errors.amount}>
            <Input
              id="x-amount"
              autoFocus
              type="number"
              inputMode="numeric"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="text-lg font-bold"
            />
          </Field>
          <Field label="Date" htmlFor="x-date" error={errors.date}>
            <Input
              id="x-date"
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value || today)}
            />
          </Field>
        </div>
        {backdated && (
          <p className="bg-muted text-muted-foreground rounded-[10px] p-3 text-sm" data-testid="expense-backdated">
            Dépense oubliée : elle sera comptée au {date.split("-").reverse().join("/")}, sans toucher au tiroir
            d&apos;aujourd&apos;hui.
          </p>
        )}
        <Field label="Catégorie" error={errors.categoryId}>
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger>
              <SelectValue placeholder="Choisir" />
            </SelectTrigger>
            <SelectContent>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {stockable && (
          <div className="border-border flex flex-col gap-4 rounded-[10px] border p-4">
            <label className="flex items-center justify-between gap-4">
              <span>
                <span className="block text-sm font-semibold">Ajouter au stock</span>
                <span className="text-muted-foreground block text-sm">
                  Marchandise achetée : la quantité entre dans le stock.
                </span>
              </span>
              <Switch checked={toStock} onCheckedChange={setToStock} aria-label="Ajouter au stock" />
            </label>
            {toStock && (
              <div className="grid grid-cols-[1fr_7rem] gap-3">
                <Field label="Produit" error={errors["stock.productId"]}>
                  <Select value={productId} onValueChange={setProductId}>
                    <SelectTrigger aria-label="Produit acheté">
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
                <Field label="Quantité" htmlFor="x-qty" error={errors["stock.quantity"]}>
                  <Input
                    id="x-qty"
                    inputMode="numeric"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))}
                  />
                </Field>
                {unitCost > 0 && (
                  <p className="text-muted-foreground col-span-2 -mt-1 text-sm">
                    Soit {formatNumber(unitCost)} FCFA l&apos;unité.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        <Field label="Description" htmlFor="x-desc" error={errors.description}>
          <Textarea
            id="x-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex. Mèches, facture Senelec…"
          />
        </Field>
        {!cashOnly && (
          <Field label="Payée par">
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
        )}
        {reserveAllowed && method === "CASH" && !backdated && (
          <Field label="D'où vient l'argent ?">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="D'où vient l'argent ?">
              <SourceOption
                active={source === "DRAWER"}
                disabled={!registerOpen}
                onClick={() => setSource("DRAWER")}
                title="Tiroir du jour"
                hint={registerOpen ? "Retiré de la caisse ouverte" : "La caisse est fermée"}
                testId="source-drawer"
              />
              <SourceOption
                active={source === "RESERVE"}
                onClick={() => setSource("RESERVE")}
                title="Réserve (jours précédents)"
                hint="Ne touche pas au tiroir"
                testId="source-reserve"
              />
            </div>
          </Field>
        )}
        {drawerShort && (
          <p
            className="bg-warning-soft text-warning rounded-[10px] p-3 text-sm font-semibold"
            data-testid="drawer-short"
          >
            Le tiroir ne contient que {formatNumber(drawerCash!)} FCFA.
            {reserveAllowed
              ? " Choisissez « Réserve (jours précédents) » si vous payez avec l'argent gardé des jours précédents."
              : " Demandez au gérant d'enregistrer cette dépense."}
          </p>
        )}
        {paidFromRegister && !registerOpen && (
          <p className="bg-warning-soft text-warning rounded-[10px] p-3 text-sm font-semibold">
            Ouvrez la caisse pour enregistrer une dépense.
          </p>
        )}
        <div>
          <input
            ref={fileRef}
            type="file"
            accept={ATTACHMENT_TYPES.join(",")}
            capture="environment"
            className="hidden"
            onChange={(e) => void pickFile(e.target.files?.[0])}
          />
          {file ? (
            <div className="border-border flex items-center gap-2 rounded-[10px] border p-3 text-sm">
              <Paperclip className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-semibold">{file.name}</span>
              <span className="text-muted-foreground">{Math.round(file.size / 1024)} Ko</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setFile(null)}
                aria-label="Retirer le justificatif"
              >
                <X />
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" className="w-full" onClick={() => fileRef.current?.click()}>
              <Paperclip /> Joindre un justificatif (photo ou PDF)
            </Button>
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={
            pending ||
            !amount ||
            !categoryId ||
            (paidFromRegister && !registerOpen) ||
            drawerShort ||
            (withStock && (!productId || qty <= 0))
          }
        >
          {pending ? "Enregistrement…" : "Enregistrer la dépense"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteExpenseButton({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useServerAction();
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground hover:text-destructive"
        onClick={() => setOpen(true)}
        aria-label={`Supprimer ${label}`}
      >
        <Trash2 />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer la dépense ?</DialogTitle>
            <DialogDescription>
              {label}. Elle sera retirée des totaux ; la suppression reste visible dans le journal d&apos;activité.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Motif" htmlFor="x-reason">
              <Input
                id="x-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex. saisie en double"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              disabled={pending || reason.trim().length < 3}
              onClick={() =>
                run(() => deleteExpenseAction(id, reason.trim()), {
                  success: "Dépense supprimée",
                  onSuccess: () => setOpen(false),
                })
              }
            >
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SourceOption({
  active,
  disabled = false,
  onClick,
  title,
  hint,
  testId,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  hint: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "rounded-[10px] border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        active ? "border-foreground bg-muted/60" : "border-border hover:bg-muted/40",
      )}
    >
      <span className="block text-sm font-semibold">{title}</span>
      <span className="text-muted-foreground block text-xs">{hint}</span>
    </button>
  );
}
