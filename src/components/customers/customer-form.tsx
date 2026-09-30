"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { customerSchema } from "@/lib/validators/customers";
import { saveCustomerAction } from "@/server/actions/customers";

type Values = z.input<typeof customerSchema>;
export type SavedCustomer = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  lastVisitAt: Date | null;
};

/** Formulaire cliente : version rapide (caisse) ou complète (fiche). */
export function CustomerForm({
  customerId,
  defaultValues,
  compact = false,
  onSaved,
  submitLabel = "Enregistrer",
}: {
  customerId?: string;
  defaultValues?: Partial<Values>;
  compact?: boolean;
  onSaved?: (c: SavedCustomer) => void;
  submitLabel?: string;
}) {
  const [pending, startTransition] = useTransition();
  const form = useForm<Values>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      phone: "",
      email: "",
      birthDate: "",
      notes: "",
      marketingConsent: false,
      ...defaultValues,
    },
  });
  const e = form.formState.errors;
  const marketingConsentValue = useWatch({ control: form.control, name: "marketingConsent" });

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = await saveCustomerAction(values, customerId);
      if (!res.ok) {
        toast.error(res.error);
        for (const [k, msg] of Object.entries(res.fieldErrors ?? {}))
          form.setError(k as keyof Values, { message: msg });
        return;
      }
      toast.success(customerId ? "Fiche cliente mise à jour" : "Cliente créée");
      onSaved?.(res.data);
    });
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom" htmlFor="c-first" error={e.firstName?.message}>
          <Input id="c-first" autoFocus {...form.register("firstName")} />
        </Field>
        <Field label="Nom" htmlFor="c-last" error={e.lastName?.message}>
          <Input id="c-last" {...form.register("lastName")} />
        </Field>
      </div>
      <Field label="Téléphone" htmlFor="c-phone" error={e.phone?.message}>
        <Input id="c-phone" inputMode="tel" placeholder="77 123 45 67" {...form.register("phone")} />
      </Field>
      {!compact && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="E-mail (facultatif)" htmlFor="c-email" error={e.email?.message}>
              <Input id="c-email" type="email" {...form.register("email")} />
            </Field>
            <Field label="Date de naissance (facultatif)" htmlFor="c-birth" error={e.birthDate?.message}>
              <Input id="c-birth" type="date" {...form.register("birthDate")} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="c-notes" error={e.notes?.message} hint="Préférences, allergies, habitudes…">
            <Textarea id="c-notes" {...form.register("notes")} />
          </Field>
          <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
            <span>
              <span className="block text-sm font-semibold">Accepte les messages</span>
              <span className="text-muted-foreground block text-sm">Rappels et offres par WhatsApp / SMS</span>
            </span>
            <Switch checked={marketingConsentValue} onCheckedChange={(v) => form.setValue("marketingConsent", v)} />
          </label>
        </>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Enregistrement…" : submitLabel}
      </Button>
    </form>
  );
}
