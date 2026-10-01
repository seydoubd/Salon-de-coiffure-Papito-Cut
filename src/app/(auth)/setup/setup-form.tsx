"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setupSchema } from "@/lib/validators/settings";
import { setupAction } from "@/server/actions/auth";

export function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<z.input<typeof setupSchema>>({
    resolver: zodResolver(setupSchema),
    defaultValues: { salonName: "", salonPhone: "", salonAddress: "", fullName: "", email: "", password: "" },
  });
  const e = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const res = await setupAction(values);
      if (!res.ok) return setError(res.error);
      router.replace("/parametres?bienvenue=1");
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-5" noValidate>
      <div className="kicker-muted">Le salon</div>
      <Field label="Nom du salon" htmlFor="salonName" error={e.salonName?.message}>
        <Input id="salonName" autoFocus {...form.register("salonName")} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Téléphone" htmlFor="salonPhone" error={e.salonPhone?.message}>
          <Input id="salonPhone" inputMode="tel" {...form.register("salonPhone")} />
        </Field>
        <Field label="Adresse" htmlFor="salonAddress" error={e.salonAddress?.message}>
          <Input id="salonAddress" {...form.register("salonAddress")} />
        </Field>
      </div>
      <div className="kicker-muted mt-2">Votre compte propriétaire</div>
      <Field label="Votre nom" htmlFor="fullName" error={e.fullName?.message}>
        <Input id="fullName" autoComplete="name" {...form.register("fullName")} />
      </Field>
      <Field label="Identifiant de connexion" htmlFor="email" error={e.email?.message} hint="Téléphone, nom ou e-mail.">
        <Input id="email" autoComplete="username" autoCapitalize="none" {...form.register("email")} />
      </Field>
      <Field label="Mot de passe" htmlFor="password" error={e.password?.message} hint="8 caractères minimum.">
        <Input id="password" type="password" autoComplete="new-password" {...form.register("password")} />
      </Field>
      {error && (
        <p className="bg-destructive-soft text-destructive rounded-[10px] px-4 py-3 text-sm font-semibold" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" variant="brand" disabled={pending}>
        <Store />
        {pending ? "Création…" : "Créer mon salon"}
      </Button>
    </form>
  );
}
