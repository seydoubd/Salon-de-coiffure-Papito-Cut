"use client";
import { useState } from "react";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { useServerAction } from "@/hooks/use-server-action";
import { REMINDER_MESSAGE_MAX, type ReminderSettings } from "@/lib/domain/reminders";
import { saveReminderSettingsAction } from "@/server/actions/reminders";

const MESSAGES = [
  { key: "messageCard", label: "Message avec la carte de fidélité" },
  { key: "messageReward", label: "Message quand la coupe offerte est disponible" },
  { key: "messagePlain", label: "Message quand la fidélité est désactivée" },
] as const;

export function ReminderSettingsForm({ settings }: { settings: ReminderSettings }) {
  const [delay, setDelay] = useState(String(settings.delayDays));
  const [messages, setMessages] = useState({
    messageCard: settings.messageCard,
    messageReward: settings.messageReward,
    messagePlain: settings.messagePlain,
  });
  const { pending, run } = useServerAction();

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Relances des clients absents</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveReminderSettingsAction({ delayDays: Number(delay), ...messages }), {
              success: "Réglages enregistrés",
            });
          }}
        >
          <Field
            label="Nombre de jours avant d'apparaître dans la liste"
            htmlFor="r-delay"
            hint="Entre 7 et 365 jours."
          >
            <Input
              id="r-delay"
              inputMode="numeric"
              value={delay}
              onChange={(e) => setDelay(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <p className="text-muted-foreground text-sm">
            Dans les messages : {"{prénom}"}, {"{salon}"}, {"{tampons}"} (ex. 7/10), {"{reste}"} (tampons manquants) et{" "}
            {"{lien}"} (carte en ligne) sont remplacés automatiquement.
          </p>
          {MESSAGES.map((m) => (
            <Field
              key={m.key}
              label={m.label}
              htmlFor={`r-${m.key}`}
              hint={`${messages[m.key].length}/${REMINDER_MESSAGE_MAX} caractères`}
            >
              <Textarea
                id={`r-${m.key}`}
                rows={4}
                maxLength={REMINDER_MESSAGE_MAX}
                value={messages[m.key]}
                onChange={(e) => setMessages((v) => ({ ...v, [m.key]: e.target.value }))}
              />
            </Field>
          ))}
          <Button type="submit" disabled={pending} data-testid="reminders-save">
            {pending ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
