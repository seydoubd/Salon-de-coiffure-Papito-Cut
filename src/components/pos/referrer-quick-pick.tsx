"use client";
import { useQueryClient } from "@tanstack/react-query";
import { UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { CustomerSearchDialog } from "@/components/customers/customer-search-dialog";
import { useServerAction } from "@/hooks/use-server-action";
import { setReferrerAction } from "@/server/actions/loyalty";

/** Caisse : « Parrainé par ? » enregistre le parrain tout de suite (en ligne seulement). */
export function ReferrerQuickPick({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { pending, run } = useServerAction();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={pending}
        className="text-brand mt-2 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
        data-testid="pos-set-referrer"
      >
        <UserRoundPlus className="size-4" /> Parrainé par ?
      </button>
      <CustomerSearchDialog
        open={open}
        onOpenChange={setOpen}
        title="Parrainé par"
        description="Cherchez le client qui l'a fait venir."
        excludeId={customerId}
        onPick={(hit) => {
          setOpen(false);
          run(() => setReferrerAction({ customerId, referrerId: hit.id }), {
            success: `Parrain enregistré : ${hit.firstName}`,
            refresh: false,
            onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["customers", customerId, "loyalty"] }),
          });
        }}
      />
    </>
  );
}
