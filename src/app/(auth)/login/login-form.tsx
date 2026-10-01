"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { LogIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginSchema } from "@/lib/validators/settings";
import { loginAction } from "@/server/actions/auth";
import type { z } from "zod";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<z.input<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const res = await loginAction(values);
      if (!res.ok) return setError(res.error);
      router.replace(next);
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-5" noValidate>
      <Field label="Identifiant" htmlFor="email" error={form.formState.errors.email?.message}>
        <Input
          id="email"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Téléphone, nom ou e-mail"
          autoFocus
          {...form.register("email")}
        />
      </Field>
      <Field label="Mot de passe" htmlFor="password" error={form.formState.errors.password?.message}>
        <Input id="password" type="password" autoComplete="current-password" {...form.register("password")} />
      </Field>
      {error && (
        <p className="bg-destructive-soft text-destructive rounded-[10px] px-4 py-3 text-sm font-semibold" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending} className="mt-2">
        <LogIn />
        {pending ? "Connexion…" : "Se connecter"}
      </Button>
    </form>
  );
}
