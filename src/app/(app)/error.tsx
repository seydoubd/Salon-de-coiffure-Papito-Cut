"use client";
import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Erreur inattendue dans un écran : message clair, possibilité de réessayer sans perdre la navigation. */
export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
      <span className="bg-destructive-soft text-destructive grid size-14 place-items-center rounded-2xl">
        <TriangleAlert className="size-7" />
      </span>
      <h1 className="text-2xl font-bold">Cette page n&apos;a pas pu s&apos;afficher</h1>
      <p className="text-muted-foreground text-[15px]">
        Aucune donnée n&apos;a été perdue. Réessayez ; si le problème continue, vérifiez la connexion internet.
        {error.digest && <span className="mt-2 block text-xs">Référence : {error.digest}</span>}
      </p>
      <div className="flex gap-2">
        <Button variant="brand" onClick={() => retry()}>
          <RotateCcw /> Réessayer
        </Button>
        <Button asChild variant="outline">
          <Link href="/">Tableau de bord</Link>
        </Button>
      </div>
    </div>
  );
}
