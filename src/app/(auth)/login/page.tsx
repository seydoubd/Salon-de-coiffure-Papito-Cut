import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuth } from "@/server/auth/session";
import { isSetupOpen } from "@/server/services/settings";
import { db } from "@/server/db";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getAuth()) redirect("/");
  const setupOpen = await isSetupOpen(db);
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  return (
    <div>
      <div className="kicker mb-3">Bienvenue</div>
      <h1 className="text-3xl font-bold tracking-[-0.02em]">Connexion</h1>
      <p className="mt-2 text-[15px] italic text-muted-foreground">Connectez-vous pour ouvrir la caisse.</p>
      <LoginForm next={next} />
      {setupOpen && (
        <p className="mt-8 rounded-asym-sm border border-border bg-card p-4 text-[15px]">
          Première installation ?{" "}
          <Link href="/setup" className="font-bold text-brand underline-offset-4 hover:underline">
            Créer mon salon
          </Link>
        </p>
      )}
    </div>
  );
}
