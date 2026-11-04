"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import { formatNumber } from "@/lib/format";
import { productSchema, type ProductInput } from "@/lib/validators/stock";
import { saveProductAction } from "@/server/actions/stock";

const NO_CATEGORY = "none";
const nullableNumber = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));

export function ProductForm({
  productId,
  defaultValues,
  categories,
  currency,
  onSaved,
}: {
  productId?: string;
  defaultValues?: Partial<ProductInput>;
  categories: { id: string; name: string }[];
  currency: string;
  onSaved?: () => void;
}) {
  const { pending, run } = useServerAction();
  // Dépôt-vente : on saisit ce qui revient au déposant et la marge du salon ; le prix de vente en découle.
  const initialSale = Number(defaultValues?.salePrice ?? 0);
  const initialShare =
    defaultValues?.consignment && defaultValues.supplierShareType === "PERCENT"
      ? Math.round((initialSale * Number(defaultValues.supplierShareValue ?? 0)) / 100)
      : Number(defaultValues?.supplierShareValue ?? 0);
  const [marginInput, setMarginInput] = useState<string>(
    defaultValues?.consignment ? String(Math.max(0, initialSale - initialShare)) : "",
  );
  const form = useForm<ProductInput>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: "",
      categoryId: categories[0]?.id ?? null,
      salePrice: 0,
      purchasePrice: 0,
      alertThreshold: 3,
      sku: "",
      commissionPercent: null,
      isActive: true,
      initialStock: 0,
      consignment: false,
      supplierName: "",
      supplierShareType: "AMOUNT",
      supplierShareValue: 0,
      ...defaultValues,
      ...(defaultValues?.consignment ? { supplierShareType: "AMOUNT" as const, supplierShareValue: initialShare } : {}),
    },
  });
  const e = form.formState.errors;
  const [isActive, salePrice, purchasePrice, consignment, shareValue] = useWatch({
    control: form.control,
    name: ["isActive", "salePrice", "purchasePrice", "consignment", "supplierShareValue"],
  });
  // Dépôt-vente : le « coût » d'une unité est ce qui est reversé au déposant.
  const unitCost = consignment ? Number(shareValue) || 0 : Number(purchasePrice);
  const margin = Number(salePrice) - unitCost;

  /** Dépôt-vente : prix de vente = prix du déposant + marge du salon. */
  function syncConsignmentPrice(share: number, marginValue: number) {
    form.setValue("salePrice", Math.max(0, Math.round(share) + Math.round(marginValue)), { shouldValidate: false });
  }
  function toggleConsignment(v: boolean) {
    form.setValue("consignment", v);
    if (v) {
      form.setValue("supplierShareType", "AMOUNT");
      let share = Number(form.getValues("supplierShareValue")) || 0;
      let m = Number(marginInput) || 0;
      // Produit déjà saisi avec un prix d'achat : il devient le prix du déposant, la marge reste la même.
      const purchase = Number(form.getValues("purchasePrice")) || 0;
      const sale = Number(form.getValues("salePrice")) || 0;
      if (share === 0 && m === 0 && purchase > 0) {
        share = purchase;
        m = Math.max(0, sale - purchase);
        form.setValue("supplierShareValue", share);
        setMarginInput(String(m));
      }
      if (share > 0 || m > 0) syncConsignmentPrice(share, m);
    }
  }

  const onSubmit = form.handleSubmit((values) =>
    run(() => saveProductAction(values, productId), {
      success: productId ? "Produit mis à jour" : "Produit ajouté",
      onSuccess: () => onSaved?.(),
      onError: (r) => {
        for (const [k, msg] of Object.entries(r.fieldErrors ?? {}))
          form.setError(k as keyof ProductInput, { message: msg });
      },
    }),
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Field label="Nom du produit" htmlFor="p-name" error={e.name?.message}>
        <Input id="p-name" autoFocus placeholder="Ex. Gel coiffant, Bissap…" {...form.register("name")} />
      </Field>
      <Field label="Rayon">
        <Controller
          control={form.control}
          name="categoryId"
          render={({ field }) => (
            <Select
              value={field.value ?? NO_CATEGORY}
              onValueChange={(v) => field.onChange(v === NO_CATEGORY ? null : v)}
            >
              <SelectTrigger aria-label="Rayon">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY}>Sans rayon</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
      {!consignment && (
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Prix de vente (${currency})`} htmlFor="p-price" error={e.salePrice?.message}>
            <Input id="p-price" type="number" inputMode="numeric" min={0} step={100} {...form.register("salePrice")} />
          </Field>
          <Field label={`Prix d'achat (${currency})`} htmlFor="p-cost" error={e.purchasePrice?.message}>
            <Input
              id="p-cost"
              type="number"
              inputMode="numeric"
              min={0}
              step={50}
              {...form.register("purchasePrice")}
            />
          </Field>
        </div>
      )}
      <div className="border-border flex flex-col gap-4 rounded-[10px] border p-4">
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Dépôt-vente</span>
            <span className="text-muted-foreground block text-sm">
              Le fournisseur est payé quand le produit est vendu, pas à la réception.
              {productId && !defaultValues?.consignment && consignment
                ? " Les ventes de ce produit depuis le 1er du mois lui seront aussi dues."
                : productId && defaultValues?.consignment && !consignment
                  ? " Désactivé : ce produit appartient au salon, ses ventes ne seront plus dues à un déposant."
                  : ""}
            </span>
          </span>
          <Switch checked={consignment} onCheckedChange={toggleConsignment} aria-label="Dépôt-vente" />
        </label>
        {consignment && (
          <>
            <Field label="Fournisseur" htmlFor="p-supplier" error={e.supplierName?.message}>
              <Input id="p-supplier" placeholder="Nom du fournisseur" {...form.register("supplierName")} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field
                label={`Prix du déposant (${currency})`}
                htmlFor="p-share"
                error={e.supplierShareValue?.message}
                hint="À lui reverser par unité vendue."
              >
                <Input
                  id="p-share"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={50}
                  data-testid="consignment-supplier-price"
                  {...form.register("supplierShareValue", {
                    onChange: (ev) => syncConsignmentPrice(Number(ev.target.value) || 0, Number(marginInput) || 0),
                  })}
                />
              </Field>
              <Field label={`Ma marge (${currency})`} htmlFor="p-margin" hint="Ce que garde le salon par unité.">
                <Input
                  id="p-margin"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={50}
                  value={marginInput}
                  data-testid="consignment-margin"
                  onChange={(ev) => {
                    setMarginInput(ev.target.value);
                    syncConsignmentPrice(Number(shareValue) || 0, Number(ev.target.value) || 0);
                  }}
                />
              </Field>
            </div>
            <div className="bg-muted/60 flex items-center justify-between rounded-[10px] px-3 py-2.5 text-sm">
              <span className="text-muted-foreground">Prix de vente en caisse</span>
              <span className="tabular font-extrabold" data-testid="consignment-sale-price">
                {formatNumber(Number(salePrice) || 0)} {currency}
              </span>
            </div>
            {e.salePrice?.message && <p className="text-destructive -mt-2 text-sm">{e.salePrice.message}</p>}
          </>
        )}
      </div>
      {!consignment && Number(salePrice) > 0 && unitCost > 0 && (
        <p className="text-muted-foreground -mt-2 text-sm">
          {"Marge par unité :"}{" "}
          <span className={margin < 0 ? "text-destructive font-bold" : "text-foreground font-bold"}>
            {formatNumber(margin)} {currency}
          </span>
        </p>
      )}
      <div className="grid grid-cols-2 gap-4">
        {!productId && (
          <Field label="Quantité en stock" htmlFor="p-stock" error={e.initialStock?.message}>
            <Input id="p-stock" type="number" inputMode="numeric" min={0} {...form.register("initialStock")} />
          </Field>
        )}
        <Field
          label="Alerte à partir de"
          htmlFor="p-alert"
          error={e.alertThreshold?.message}
          hint="Prévenu quand il en reste autant ou moins."
        >
          <Input id="p-alert" type="number" inputMode="numeric" min={0} {...form.register("alertThreshold")} />
        </Field>
      </div>
      <Field label="Code-barres ou référence (facultatif)" htmlFor="p-sku" error={e.sku?.message}>
        <Input id="p-sku" {...form.register("sku")} />
      </Field>
      <Field
        label="Commission du vendeur (%)"
        htmlFor="p-rate"
        error={e.commissionPercent?.message}
        hint="Laissez vide : pas de commission sur ce produit."
      >
        <Input
          id="p-rate"
          type="number"
          inputMode="decimal"
          step="0.5"
          min={0}
          max={100}
          {...form.register("commissionPercent", { setValueAs: nullableNumber })}
        />
      </Field>
      <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
        <span>
          <span className="block text-sm font-semibold">En vente à la caisse</span>
          <span className="text-muted-foreground block text-sm">Un produit masqué reste dans le stock.</span>
        </span>
        <Switch checked={isActive} onCheckedChange={(v) => form.setValue("isActive", v)} />
      </label>
      <Button type="submit" size="lg" disabled={pending} data-testid="save-product">
        {pending ? "Enregistrement…" : "Enregistrer"}
      </Button>
      {productId && (
        <p className="text-muted-foreground text-center text-xs">
          Le stock se modifie par une réception ou un ajustement, pour garder la trace de chaque mouvement.
        </p>
      )}
    </form>
  );
}
