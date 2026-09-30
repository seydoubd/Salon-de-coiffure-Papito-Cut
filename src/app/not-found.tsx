import { SearchX } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="bg-background flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <span className="bg-muted text-muted-foreground grid size-14 place-items-center rounded-2xl">
        <SearchX className="size-7" />
      </span>
      <h1 className="text-2xl font-bold">Page introuvable</h1>
      <p className="text-muted-foreground max-w-sm text-[15px]">
        Ce lien n&apos;existe pas ou l&apos;élément a été supprimé.
      </p>
      <Button asChild variant="brand">
        <Link href="/">Retour à l&apos;accueil</Link>
      </Button>
    </div>
  );
}
