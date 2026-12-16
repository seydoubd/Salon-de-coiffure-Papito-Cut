"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, PencilLine, Plus, Ticket } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/shared/field";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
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
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import { sessionValue } from "@/lib/domain/cards";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cardPlanSchema, type CardPlanInput } from "@/lib/validators/cards";
import { archiveCardPlanAction, saveCardPlanAction } from "@/server/actions/cards";

export type AdminCardPlan = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  sessions: number;
  validityDays: number | null;
  serviceIds: string[];
  isActive: boolean;
};

/** Forfaits prépayés (ex. 6 coiffures pour 20 000 FCFA). */
export function CardPlanAdmin({
  plans,
  services,
  canManage,
  currency,
}: {
  plans: AdminCardPlan[];
  services: { id: string; name: string }[];
  canManage: boolean;
  currency: string;
}) {
  const [editing, setEditing] = useState<AdminCardPlan | "new" | null>(null);
  const { run } = useServerAction();
  const serviceName = new Map(services.map((s) => [s.id, s.name]));

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="kicker">Forfaits prépayés</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Le client paie le forfait une fois en caisse ; sa carte (gratuite) est créditée des séances, utilisées au
            fil des visites.
          </p>
        </div>
        {canManage && (
          <Button variant="outline" onClick={() => setEditing("new")}>
            <Plus /> Nouveau forfait
          </Button>
        )}
      </div>
      {plans.length === 0 ? (
        <Card className="text-muted-foreground flex items-center gap-4 p-5 text-sm">
          <Ticket className="text-faint size-8 shrink-0" />
          Aucun forfait prépayé. Exemple : 6 coiffures payées 20 000 {currency} d&apos;avance, valables 6 mois.
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} className={cn("flex flex-col gap-3 p-4", !p.isActive && "opacity-60")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 leading-tight font-extrabold tracking-[0.02em] uppercase">
                    <Ticket className="text-brand size-4 shrink-0" /> {p.name}
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-sm">
                    {p.sessions} séances · {p.validityDays ? `valable ${p.validityDays} jours` : "sans limite de durée"}
                  </div>
                </div>
                <div className="text-right">
                  <div className="tabular text-lg font-extrabold">{formatNumber(p.price)}</div>
                  <div className="text-muted-foreground text-[11px] font-bold">{currency}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="brand">
                  {formatNumber(sessionValue(p.price, p.sessions))} {currency} / séance
                </Badge>
                {p.serviceIds.length === 0 ? (
                  <Badge variant="outline">Toutes les prestations</Badge>
                ) : (
                  p.serviceIds.map((id) => (
                    <Badge key={id} variant="outline">
                      {serviceName.get(id) ?? "Prestation archivée"}
                    </Badge>
                  ))
                )}
                {!p.isActive && <Badge>Plus proposé</Badge>}
              </div>
              {canManage && (
                <div className="border-border mt-auto flex justify-end gap-1 border-t pt-3">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setEditing(p)}
                    aria-label={`Modifier ${p.name}`}
                  >
                    <PencilLine />
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-destructive"
                        aria-label={`Archiver ${p.name}`}
                      >
                        <Archive />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogTitle>Archiver « {p.name} » ?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Il ne sera plus proposé en caisse. Les forfaits déjà payés restent utilisables jusqu&apos;à leur
                        dernière séance.
                      </AlertDialogDescription>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive hover:bg-destructive/90"
                          onClick={() => run(() => archiveCardPlanAction(p.id), { success: "Forfait archivé" })}
                        >
                          Archiver
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Nouveau forfait prépayé" : "Modifier le forfait"}</DialogTitle>
            <DialogDescription>Les forfaits déjà payés conservent leurs conditions d&apos;origine.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-6">
            {editing !== null && (
              <CardPlanForm
                key={editing === "new" ? "new" : editing.id}
                plan={editing === "new" ? null : editing}
                services={services}
                currency={currency}
                onSaved={() => setEditing(null)}
              />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function CardPlanForm({
  plan,
  services,
  currency,
  onSaved,
}: {
  plan: AdminCardPlan | null;
  services: { id: string; name: string }[];
  currency: string;
  onSaved: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const form = useForm<CardPlanInput>({
    resolver: zodResolver(cardPlanSchema),
    defaultValues: plan
      ? { ...plan, description: plan.description ?? "" }
      : { name: "", description: "", price: 20000, sessions: 6, validityDays: 180, serviceIds: [], isActive: true },
  });
  const e = form.formState.errors;
  const isActiveValue = useWatch({ control: form.control, name: "isActive" });
  const price = Number(useWatch({ control: form.control, name: "price" })) || 0;
  const sessions = Number(useWatch({ control: form.control, name: "sessions" })) || 0;

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = await saveCardPlanAction(values, plan?.id);
      if (!res.ok) {
        toast.error(res.error);
        for (const [k, msg] of Object.entries(res.fieldErrors ?? {}))
          form.setError(k as keyof CardPlanInput, { message: msg });
        return;
      }
      toast.success(plan ? "Forfait mis à jour" : "Forfait créé");
      onSaved();
    });
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Field label="Nom" htmlFor="cp-name" error={e.name?.message}>
        <Input id="cp-name" autoFocus placeholder="Ex. Forfait 6 coiffures" {...form.register("name")} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label={`Prix (${currency})`} htmlFor="cp-price" error={e.price?.message}>
          <Input id="cp-price" type="number" inputMode="numeric" min={0} step={500} {...form.register("price")} />
        </Field>
        <Field label="Nombre de séances" htmlFor="cp-sessions" error={e.sessions?.message}>
          <Input id="cp-sessions" type="number" inputMode="numeric" min={1} {...form.register("sessions")} />
        </Field>
      </div>
      {price > 0 && sessions > 0 && (
        <p className="text-muted-foreground -mt-2 text-sm">
          Valeur d&apos;une séance :{" "}
          <span className="text-foreground font-bold">
            {formatNumber(sessionValue(price, sessions))} {currency}
          </span>{" "}
          (base des commissions des coiffeurs).
        </p>
      )}
      <Field
        label="Validité (jours)"
        htmlFor="cp-validity"
        error={e.validityDays?.message}
        hint="Laissez vide pour un forfait sans limite de durée."
      >
        <Input
          id="cp-validity"
          type="number"
          inputMode="numeric"
          min={1}
          {...form.register("validityDays", {
            setValueAs: (v) => (v === "" || v === null || v === undefined ? null : Number(v)),
          })}
        />
      </Field>
      <Field
        label="Prestations habituelles"
        error={e.serviceIds?.message}
        hint="Le forfait est valable sur toutes les prestations. Celles choisies ici sont décomptées en priorité."
      >
        <Controller
          control={form.control}
          name="serviceIds"
          render={({ field }) => (
            <div className="border-border flex max-h-56 flex-wrap gap-1.5 overflow-y-auto rounded-[10px] border p-2">
              {services.map((s) => {
                const on = field.value.includes(s.id);
                return (
                  <button
                    type="button"
                    key={s.id}
                    aria-pressed={on}
                    onClick={() => field.onChange(on ? field.value.filter((v) => v !== s.id) : [...field.value, s.id])}
                    className={cn(
                      "h-9 rounded-full border px-3 text-sm font-semibold transition",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border hover:border-foreground/30",
                    )}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}
        />
      </Field>
      <Field label="Description (facultatif)" htmlFor="cp-desc" error={e.description?.message}>
        <Textarea id="cp-desc" rows={2} {...form.register("description")} />
      </Field>
      <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
        <span>
          <span className="block text-sm font-semibold">Proposé en caisse</span>
          <span className="text-muted-foreground block text-sm">Désactivez pour ne plus le proposer.</span>
        </span>
        <Switch checked={isActiveValue} onCheckedChange={(v) => form.setValue("isActive", v)} />
      </label>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Enregistrement…" : "Enregistrer"}
      </Button>
    </form>
  );
}
