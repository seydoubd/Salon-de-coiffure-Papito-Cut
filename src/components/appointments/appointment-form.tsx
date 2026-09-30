"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { House } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { CustomerPicker } from "@/components/pos/customer-picker";
import type { PosCustomer, PosEmployee, PosService } from "@/components/pos/use-cart";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatNumber, fullName } from "@/lib/format";
import { appointmentSchema, type AppointmentInput } from "@/lib/validators/appointments";
import { saveAppointmentAction } from "@/server/actions/appointments";

export function AppointmentForm({
  appointmentId,
  defaultValues,
  customer: initialCustomer,
  services,
  employees,
  tz,
  onSaved,
}: {
  appointmentId?: string;
  defaultValues: Partial<AppointmentInput>;
  customer: PosCustomer | null;
  services: PosService[];
  employees: PosEmployee[];
  tz: string;
  onSaved: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [customer, setCustomer] = useState<PosCustomer | null>(initialCustomer);
  const form = useForm<AppointmentInput>({
    resolver: zodResolver(appointmentSchema),
    defaultValues: {
      customerId: initialCustomer?.id ?? "",
      serviceId: services[0]?.id ?? "",
      employeeId: employees[0]?.id ?? "",
      durationMinutes: services[0]?.durationMinutes ?? 30,
      status: "SCHEDULED",
      notes: "",
      atHome: false,
      address: "",
      ...defaultValues,
    },
  });
  const e = form.formState.errors;
  const atHome = useWatch({ control: form.control, name: "atHome" });

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = await saveAppointmentAction(values, appointmentId);
      if (!res.ok) {
        toast.error(res.error);
        for (const [k, msg] of Object.entries(res.fieldErrors ?? {}))
          form.setError(k as keyof AppointmentInput, { message: msg });
        return;
      }
      toast.success(appointmentId ? "Rendez-vous modifié" : "Rendez-vous créé");
      onSaved();
    });
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Field label="Client" error={e.customerId ? "Choisissez ou créez un client" : undefined}>
        <CustomerPicker
          customer={customer}
          tz={tz}
          optional={false}
          onChange={(c) => {
            setCustomer(c);
            form.setValue("customerId", c?.id ?? "", { shouldValidate: !!c });
          }}
        />
      </Field>
      <Field label="Prestation" error={e.serviceId?.message}>
        <Controller
          control={form.control}
          name="serviceId"
          render={({ field }) => (
            <Select
              value={field.value}
              onValueChange={(v) => {
                field.onChange(v);
                const s = services.find((x) => x.id === v);
                if (s) form.setValue("durationMinutes", s.durationMinutes);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choisir une prestation" />
              </SelectTrigger>
              <SelectContent>
                {services.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {formatNumber(s.price)} F
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
      <Field label="Coiffeur" error={e.employeeId?.message}>
        <Controller
          control={form.control}
          name="employeeId"
          render={({ field }) => (
            <div className="flex flex-wrap gap-2">
              {employees.map((emp) => (
                <button
                  type="button"
                  key={emp.id}
                  onClick={() => field.onChange(emp.id)}
                  aria-pressed={field.value === emp.id}
                  className="aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background flex h-11 items-center gap-2 rounded-[10px] border px-3 text-sm font-semibold transition"
                >
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: emp.color }} />
                  {fullName(emp)}
                </button>
              ))}
            </div>
          )}
        />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Date" htmlFor="a-date" error={e.date?.message} className="col-span-3 sm:col-span-1">
          <Input id="a-date" type="date" {...form.register("date")} />
        </Field>
        <Field label="Heure" htmlFor="a-time" error={e.time?.message} className="col-span-3 sm:col-span-1">
          <Input id="a-time" type="time" step={900} {...form.register("time")} />
        </Field>
        <Field
          label="Durée (min)"
          htmlFor="a-dur"
          error={e.durationMinutes?.message}
          className="col-span-3 sm:col-span-1"
        >
          <Input id="a-dur" type="number" inputMode="numeric" min={5} step={5} {...form.register("durationMinutes")} />
        </Field>
      </div>
      <Controller
        control={form.control}
        name="atHome"
        render={({ field }) => (
          <label className="border-border flex items-center justify-between gap-3 rounded-[10px] border p-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold">
              <House className="size-4" /> À domicile
            </span>
            <Switch checked={!!field.value} onCheckedChange={field.onChange} aria-label="Rendez-vous à domicile" />
          </label>
        )}
      />
      {atHome && (
        <Field label="Adresse du client" htmlFor="a-address" error={e.address?.message}>
          <Input id="a-address" placeholder="Adresse ou quartier" maxLength={200} {...form.register("address")} />
        </Field>
      )}
      <Field label="Notes (facultatif)" htmlFor="a-notes" error={e.notes?.message}>
        <Textarea id="a-notes" rows={2} {...form.register("notes")} />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Enregistrement…" : appointmentId ? "Enregistrer" : "Créer le rendez-vous"}
      </Button>
    </form>
  );
}
