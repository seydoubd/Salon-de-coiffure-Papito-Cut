"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { serviceSchema, type ServiceInput } from "@/lib/validators/services";
import { saveServiceAction } from "@/server/actions/services";

const NO_CATEGORY = "none";

export function ServiceForm({
  serviceId,
  defaultValues,
  categories,
  onSaved,
}: {
  serviceId?: string;
  defaultValues?: Partial<ServiceInput>;
  categories: { id: string; name: string }[];
  onSaved?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const form = useForm<ServiceInput>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: "",
      categoryId: categories[0]?.id ?? null,
      price: 0,
      durationMinutes: 30,
      commissionPercent: null,
      description: "",
      isActive: true,
      grantsStamp: false,
      ...defaultValues,
    },
  });
  const e = form.formState.errors;
  const isActiveValue = useWatch({ control: form.control, name: "isActive" });
  const grantsStampValue = useWatch({ control: form.control, name: "grantsStamp" });

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = await saveServiceAction(values, serviceId);
      if (!res.ok) {
        toast.error(res.error);
        for (const [k, msg] of Object.entries(res.fieldErrors ?? {}))
          form.setError(k as keyof ServiceInput, { message: msg });
        return;
      }
      toast.success(serviceId ? "Prestation mise à jour" : "Prestation créée");
      onSaved?.();
    });
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Field label="Nom" htmlFor="s-name" error={e.name?.message}>
        <Input id="s-name" autoFocus {...form.register("name")} />
      </Field>
      <Field label="Catégorie">
        <Controller
          control={form.control}
          name="categoryId"
          render={({ field }) => (
            <Select
              value={field.value ?? NO_CATEGORY}
              onValueChange={(v) => field.onChange(v === NO_CATEGORY ? null : v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY}>Sans catégorie</SelectItem>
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
      <div className="grid grid-cols-2 gap-4">
        <Field label="Prix (FCFA)" htmlFor="s-price" error={e.price?.message}>
          <Input id="s-price" type="number" inputMode="numeric" min={0} step={500} {...form.register("price")} />
        </Field>
        <Field label="Durée (min)" htmlFor="s-duration" error={e.durationMinutes?.message}>
          <Input
            id="s-duration"
            type="number"
            inputMode="numeric"
            min={5}
            step={5}
            {...form.register("durationMinutes")}
          />
        </Field>
      </div>
      <Field
        label="Commission spécifique (%)"
        htmlFor="s-rate"
        error={e.commissionPercent?.message}
        hint="Laissez vide pour appliquer le taux de chaque coiffeur."
      >
        <Input
          id="s-rate"
          type="number"
          inputMode="decimal"
          step="0.5"
          min={0}
          max={100}
          {...form.register("commissionPercent", {
            setValueAs: (v) => (v === "" || v === null || v === undefined ? null : Number(v)),
          })}
        />
      </Field>
      <Field label="Description (facultatif)" htmlFor="s-desc" error={e.description?.message}>
        <Textarea id="s-desc" rows={2} {...form.register("description")} />
      </Field>
      <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
        <span>
          <span className="block text-sm font-semibold">Donne un tampon de fidélité</span>
          <span className="text-muted-foreground block text-sm">
            Chaque vente payée de cette prestation ajoute un tampon sur la carte du client.
          </span>
        </span>
        <Switch
          checked={!!grantsStampValue}
          onCheckedChange={(v) => form.setValue("grantsStamp", v)}
          data-testid="service-grants-stamp"
        />
      </label>
      <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
        <span>
          <span className="block text-sm font-semibold">Visible en caisse</span>
          <span className="text-muted-foreground block text-sm">
            Une prestation inactive n&apos;apparaît plus dans la caisse.
          </span>
        </span>
        <Switch checked={isActiveValue} onCheckedChange={(v) => form.setValue("isActive", v)} />
      </label>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Enregistrement…" : "Enregistrer"}
      </Button>
      {serviceId && (
        <p className="text-muted-foreground text-center text-xs">
          Un changement de prix ne modifie pas les ventes déjà enregistrées.
        </p>
      )}
    </form>
  );
}
