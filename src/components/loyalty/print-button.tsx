"use client";
import { Printer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export function PrintButton({ autoPrint }: { autoPrint: boolean }) {
  useEffect(() => {
    if (!autoPrint) return;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [autoPrint]);
  return (
    <div className="no-print mx-auto mb-4 flex max-w-xl gap-2 px-4">
      <Button className="flex-1" onClick={() => window.print()}>
        <Printer /> Imprimer
      </Button>
      <Button variant="outline" onClick={() => window.history.back()}>
        Retour
      </Button>
    </div>
  );
}
