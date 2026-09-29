import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { isSetupOpen } from "@/server/services/settings";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Créer mon salon" };

export default async function SetupPage() {
  if (!(await isSetupOpen(db))) redirect("/login");
  return (
    <div>
      <div className="kicker mb-3">Première installation</div>
      <h1 className="text-3xl font-bold tracking-[-0.02em]">Créer mon salon</h1>
      <p className="mt-2 text-[15px] italic text-muted-foreground">
        Votre compte propriétaire aura accès à tout. Vous ajouterez ensuite votre équipe et vos prestations.
      </p>
      <SetupForm />
    </div>
  );
}
