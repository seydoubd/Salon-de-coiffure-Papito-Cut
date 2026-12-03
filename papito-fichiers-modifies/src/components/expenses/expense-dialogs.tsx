"use client";
import { Paperclip, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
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
import { createExpenseAction, deleteExpenseAction } from "@/server/actions/expenses";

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
  today,
  cashierMode,
  registerOpen,
}: {
  categories: { id: string; name: string }[];
  today: string;
  /** Caissière : dépense payée en espèces depuis la caisse uniquement. */
  cashierMode: boolean;
  registerOpen: boolean;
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
              today={today}
              cashierMode={cashierMode}
              registerOpen={registerOpen}
              onDone={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ExpenseForm({
  categories,
  today,
  cashierMode,
  registerOpen,
  onDone,
}: {
  categories: { id: string; name: string }[];
  today: string;
  cashierMode: boolean;
  registerOpen: boolean;
  onDone: () => void;
}) {
  const { pending, run } = useServerAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState<ExpensePaymentMethod>("CASH");
  const [fromRegister, setFromRegister] = useState(cashierMode || registerOpen);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Dépense oubliée saisie à une date passée : l'argent est déjà sorti, la caisse du jour n'est pas touchée.
  const backdated = date < today;
  const paidFromRegister = !backdated && method === "CASH" && (cashierMode || fromRegister);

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
    if (file) form.set("attachment", file);
    run(() => createExpenseAction(form), {
      success: "Dépense enregistrée",
      onSuccess: onDone,
      onError: (r) => setErrors(r.fieldErrors ?? {}),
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
          <p className="bg-muted text-muted-foreground rounded-[10px] p-3 text-sm">
            Dépense oubliée : elle sera comptée au {date.split("-").reverse().join("/")}, sans toucher à la caisse
            ouverte aujourd&apos;hui.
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
        <Field label="Description" htmlFor="x-desc" error={errors.description}>
          <Textarea
            id="x-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex. Mèches, facture Senelec…"
          />
        </Field>
        {!cashierMode && (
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
        {!cashierMode && method === "CASH" && !backdated && (
          <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
            <span>
              <span className="block text-sm font-semibold">Sortie de la caisse</span>
              <span className="text-muted-foreground block text-sm">
                {registerOpen ? "Les espèces sont retirées de la caisse ouverte." : "La caisse est fermée."}
              </span>
            </span>
            <Switch checked={fromRegister && registerOpen} disabled={!registerOpen} onCheckedChange={setFromRegister} />
          </label>
        )}
        {cashierMode && !registerOpen && !backdated && (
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
          disabled={pending || !amount || !categoryId || (cashierMode && !registerOpen && !backdated)}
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
