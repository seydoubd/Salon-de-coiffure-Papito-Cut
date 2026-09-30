"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { COMPENSATION_LABELS, COMPENSATION_TYPES } from "@/lib/domain/constants";
import { cn } from "@/lib/utils";
import { employeeSchema, type EmployeeInput } from "@/lib/validators/employees";
import { saveEmployeeAction } from "@/server/actions/employees";

export const EMPLOYEE_COLORS = ["#C84E08", "#2F6FB0", "#3F9460", "#B98A1F", "#7D55B0", "#C44F7A", "#1A1714", "#8A6D5A"];

export function EmployeeForm({
  employeeId,
  defaultValues,
  canEditCompensation,
  onSaved,
}: {
  employeeId?: string;
  defaultValues?: Partial<EmployeeInput>;
  canEditCompensation: boolean;
  onSaved?: (e: { id: string }) => void;
}) {
  const [pending, startTransition] = useTransition();
  const form = useForm<EmployeeInput>({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      phone: "",
      jobTitle: "Coiffeuse",
      status: "ACTIVE",
      hireDate: "",
      color: EMPLOYEE_COLORS[0],
      compensationType: "COMMISSION",
      fixedSalary: 0,
      commissionPercent: 30,
      ...defaultValues,
    },
  });
  const e = form.formState.errors;
  const type = useWatch({ control: form.control, name: "compensationType" });
  const color = useWatch({ control: form.control, name: "color" });

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = await saveEmployeeAction(values, employeeId);
      if (!res.ok) {
        toast.error(res.error);
        for (const [k, msg] of Object.entries(res.fieldErrors ?? {}))
          form.setError(k as keyof EmployeeInput, { message: msg });
        return;
      }
      toast.success(employeeId ? "Fiche mise à jour" : "Coiffeur ajouté");
      onSaved?.(res.data);
    });
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom" htmlFor="e-first" error={e.firstName?.message}>
          <Input id="e-first" autoFocus {...form.register("firstName")} />
        </Field>
        <Field label="Nom" htmlFor="e-last" error={e.lastName?.message}>
          <Input id="e-last" {...form.register("lastName")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Téléphone" htmlFor="e-phone" error={e.phone?.message}>
          <Input id="e-phone" inputMode="tel" {...form.register("phone")} />
        </Field>
        <Field label="Poste" htmlFor="e-job" error={e.jobTitle?.message}>
          <Input id="e-job" {...form.register("jobTitle")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date d'embauche" htmlFor="e-hire" error={e.hireDate?.message}>
          <Input id="e-hire" type="date" {...form.register("hireDate")} />
        </Field>
        <Field label="Statut">
          <Controller
            control={form.control}
            name="status"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">Actif</SelectItem>
                  <SelectItem value="INACTIVE">Inactif</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </Field>
      </div>
      <Field label="Couleur (planning et graphiques)">
        <div className="flex flex-wrap gap-2">
          {EMPLOYEE_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              onClick={() => form.setValue("color", c)}
              className={cn(
                "ring-offset-background size-10 rounded-full ring-offset-2 transition",
                color?.toUpperCase() === c && "ring-foreground ring-2",
              )}
              style={{ backgroundColor: c }}
              aria-label={`Couleur ${c}`}
            />
          ))}
        </div>
      </Field>

      {canEditCompensation && (
        <div className="rounded-asym-sm border-border bg-muted/40 flex flex-col gap-4 border p-4">
          <div className="kicker">Rémunération</div>
          <Field label="Mode de rémunération">
            <Controller
              control={form.control}
              name="compensationType"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMPENSATION_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {COMPENSATION_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {type !== "COMMISSION" && (
              <Field label="Salaire fixe mensuel (FCFA)" htmlFor="e-fixed" error={e.fixedSalary?.message}>
                <Input id="e-fixed" type="number" inputMode="numeric" min={0} {...form.register("fixedSalary")} />
              </Field>
            )}
            {type !== "FIXED" && (
              <Field
                label="Commission par défaut (%)"
                htmlFor="e-rate"
                error={e.commissionPercent?.message}
                hint="Un taux défini sur une prestation est prioritaire."
              >
                <Input
                  id="e-rate"
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  min={0}
                  max={100}
                  {...form.register("commissionPercent")}
                />
              </Field>
            )}
          </div>
        </div>
      )}

      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Enregistrement…" : "Enregistrer"}
      </Button>
    </form>
  );
}
