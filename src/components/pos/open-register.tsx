"use client";
import { LockKeyholeOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { openRegisterAction } from "@/server/actions/cash";
import { Numpad } from "./numpad";

/** Ouverture de caisse : saisie du fond initial. */
export function OpenRegister({ currency, suggested }: { currency: string; suggested: number }) {
  const router = useRouter();
  const [amount, setAmount] = useState(suggested);
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      const res = await openRegisterAction({ openingFloat: amount });
      if (!res.ok) return void toast.error(res.error);
      toast.success("Caisse ouverte");
      router.refresh();
    });
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-md flex-col justify-center px-5 py-8 lg:min-h-dvh">
      <div className="kicker mb-2">Début de journée</div>
      <h1 className="text-3xl font-bold tracking-[-0.02em]">Ouvrir la journée</h1>
      <p className="text-muted-foreground mt-2 text-[15px] italic">
        Comptez les espèces du tiroir (fond de caisse), puis commencez à encaisser. Entrées, sorties et fermeture se
        font ensuite depuis cet écran.
      </p>
      <div className="rounded-asym border-foreground bg-card mt-6 border p-5">
        <div className="kicker-muted">Fond de caisse initial</div>
        <div
          className="tabular mt-2 text-[40px] leading-none font-extrabold tracking-[-0.03em]"
          data-testid="opening-float"
        >
          {formatNumber(amount)} <span className="text-lg font-bold opacity-55">{currency}</span>
        </div>
      </div>
      <Numpad value={amount} onChange={setAmount} className="mt-4" />
      <Button size="xl" variant="brand" className="mt-4" onClick={open} disabled={pending} data-testid="open-register">
        <LockKeyholeOpen /> {pending ? "Ouverture…" : "Ouvrir la caisse"}
      </Button>
    </div>
  );
}
