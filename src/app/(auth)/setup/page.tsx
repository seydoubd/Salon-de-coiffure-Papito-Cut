import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { db } from "@/server/db";
import { isSetupOpen } from "@/server/services/settings";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Créer mon salon" };

export default async function SetupPage() {
  // Toujours évalué à la demande : la page se ferme dès que le premier salon existe.
  await connection();
  if (!(await isSetupOpen(db))) redirect("/login");
  return (
    <div>
      <div className="kicker mb-3">Première installation</div>
      <h1 className="text-3xl font-bold tracking-[-0.02em]">Créer mon salon</h1>
      <p className="text-muted-foreground mt-2 text-[15px] italic">
        Votre compte propriétaire aura accès à tout. Vous ajouterez ensuite votre équipe et vos prestations.
      </p>
      <SetupForm />
    </div>
  );
}
