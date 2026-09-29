"use client";
import { Printer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export function AutoPrint({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (enabled) {
      const t = setTimeout(() => window.print(), 300);
      return () => clearTimeout(t);
    }
  }, [enabled]);
  return (
    <div className="no-print mx-auto mb-4 flex max-w-[80mm] gap-2">
      <Button className="flex-1" onClick={() => window.print()}>
        <Printer /> Imprimer
      </Button>
      <Button variant="outline" onClick={() => window.close()}>
        Fermer
      </Button>
    </div>
  );
}
