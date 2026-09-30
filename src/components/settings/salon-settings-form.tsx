"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Save } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import { ROLE_LABELS, ROLES } from "@/lib/domain/constants";
import { WEEKDAY_KEYS, WEEKDAY_LABELS } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";
import { salonSettingsSchema, type SalonSettingsInput } from "@/lib/validators/settings";
import { updateSalonAction } from "@/server/actions/settings";

const TIMEZONES = [
  "Africa/Dakar",
  "Africa/Abidjan",
  "Africa/Bamako",
  "Africa/Conakry",
  "Africa/Lagos",
  "Africa/Douala",
  "Europe/Paris",
];

export function SalonSettingsForm({ defaultValues }: { defaultValues: SalonSettingsInput }) {
  const { pending, run } = useServerAction();
  const form = useForm<SalonSettingsInput>({ resolver: zodResolver(salonSettingsSchema), defaultValues });
  const e = form.formState.errors;
  const hours = useWatch({ control: form.control, name: "openingHours" });
  const width = useWatch({ control: form.control, name: "receiptWidth" });

  const onSubmit = form.handleSubmit((values) =>
    run(() => updateSalonAction(values), {
      success: "Paramètres enregistrés",
      onError: (r) => {
        for (const [k, msg] of Object.entries(r.fieldErrors ?? {}))
          form.setError(k as keyof SalonSettingsInput, { message: msg });
      },
    }),
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Salon</CardTitle>
          <CardDescription>Ces informations apparaissent sur les tickets.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom du salon" htmlFor="s-name" error={e.name?.message}>
            <Input id="s-name" {...form.register("name")} />
          </Field>
          <Field label="Téléphone" htmlFor="s-phone" error={e.phone?.message}>
            <Input id="s-phone" inputMode="tel" {...form.register("phone")} />
          </Field>
          <Field label="Adresse" htmlFor="s-address" error={e.address?.message} className="sm:col-span-2">
            <Input id="s-address" {...form.register("address")} />
          </Field>
          <Field label="E-mail" htmlFor="s-email" error={e.email?.message}>
            <Input id="s-email" type="email" {...form.register("email")} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Devise" htmlFor="s-currency" error={e.currency?.message}>
              <Input id="s-currency" {...form.register("currency")} />
            </Field>
            <Field label="Fuseau horaire" htmlFor="s-tz" error={e.timezone?.message}>
              <Input id="s-tz" list="s-tz-list" {...form.register("timezone")} />
              <datalist id="s-tz-list">
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Horaires d&apos;ouverture</CardTitle>
          <CardDescription>Ils délimitent le planning des rendez-vous.</CardDescription>
        </CardHeader>
        <CardContent className="divide-border flex flex-col divide-y">
          {WEEKDAY_KEYS.map((day) => {
            const closed = hours?.[day]?.closed;
            return (
              <div key={day} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                <span className="w-24 font-semibold">{WEEKDAY_LABELS[day]}</span>
                <Controller
                  control={form.control}
                  name={`openingHours.${day}.closed`}
                  render={({ field }) => (
                    <label className="flex items-center gap-2 text-sm">
                      <Switch
                        checked={!field.value}
                        onCheckedChange={(v) => field.onChange(!v)}
                        aria-label={`Ouvert le ${WEEKDAY_LABELS[day]}`}
                      />
                      {field.value ? "Fermé" : "Ouvert"}
                    </label>
                  )}
                />
                <div className={cn("ml-auto flex items-center gap-2", closed && "pointer-events-none opacity-40")}>
                  <Input
                    type="time"
                    className="w-[7.5rem]"
                    aria-label="Ouverture"
                    {...form.register(`openingHours.${day}.open`)}
                  />
                  <span className="text-muted-foreground">à</span>
                  <Input
                    type="time"
                    className="w-[7.5rem]"
                    aria-label="Fermeture"
                    {...form.register(`openingHours.${day}.close`)}
                  />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ticket de caisse</CardTitle>
          <CardDescription>Largeur du rouleau de votre imprimante thermique et message de fin.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field label="Largeur du papier">
            <div className="grid grid-cols-2 gap-3 sm:max-w-md">
              {([80, 58] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => form.setValue("receiptWidth", w, { shouldDirty: true })}
                  className={cn(
                    "rounded-xl border px-4 py-3 text-left transition-colors",
                    Number(width) === w
                      ? "border-foreground bg-foreground text-background"
                      : "border-border hover:bg-muted",
                  )}
                  aria-pressed={Number(width) === w}
                >
                  <div className="font-bold">{w} mm</div>
                  <div className={cn("text-sm", Number(width) === w ? "opacity-75" : "text-muted-foreground")}>
                    {w === 80 ? "Imprimante de comptoir" : "Petite imprimante portable"}
                  </div>
                </button>
              ))}
            </div>
          </Field>
          <Field label="Message en bas du ticket" htmlFor="s-footer" error={e.receiptFooter?.message}>
            <Input id="s-footer" maxLength={200} {...form.register("receiptFooter")} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Prestations à domicile</CardTitle>
          <CardDescription>
            Frais de déplacement proposés quand une vente est marquée « À domicile ». Ils restent modifiables à chaque
            vente et ne donnent pas de commission.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Field label="Frais de déplacement (FCFA)" htmlFor="s-travel" error={e.homeTravelFee?.message}>
            <Input
              id="s-travel"
              type="number"
              inputMode="numeric"
              min={0}
              className="sm:max-w-48"
              {...form.register("homeTravelFee")}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contrôle de caisse</CardTitle>
          <CardDescription>Rôles qui doivent justifier par écrit un écart à la fermeture de caisse.</CardDescription>
        </CardHeader>
        <CardContent>
          <Controller
            control={form.control}
            name="varianceNoteRequiredFor"
            render={({ field }) => (
              <div className="grid gap-3 sm:grid-cols-2">
                {ROLES.map((role) => (
                  <label
                    key={role}
                    className="border-border flex items-center justify-between gap-3 rounded-xl border px-4 py-3"
                  >
                    <span className="font-semibold">{ROLE_LABELS[role]}</span>
                    <Switch
                      checked={field.value.includes(role)}
                      onCheckedChange={(on) =>
                        field.onChange(on ? [...field.value, role] : field.value.filter((r) => r !== role))
                      }
                    />
                  </label>
                ))}
              </div>
            )}
          />
        </CardContent>
      </Card>

      <div className="sticky bottom-20 z-10 flex justify-end lg:bottom-4">
        <Button type="submit" variant="brand" size="lg" disabled={pending} className="shadow-lg">
          <Save /> {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}
