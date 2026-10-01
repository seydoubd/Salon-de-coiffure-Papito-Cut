"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { isNetworkFailure } from "@/lib/offline/queue";
import type { ActionResult } from "@/server/actions/run";

/** Exécute une Server Action avec état de chargement, toasts et rafraîchissement de la page. */
export function useServerAction() {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  function run<T>(
    action: () => Promise<ActionResult<T>>,
    opts: {
      success?: string;
      onSuccess?: (data: T) => void;
      onError?: (r: Extract<ActionResult<T>, { ok: false }>) => void;
      /** Appelé à la place d'une erreur quand internet est coupé (l'opération peut être gardée sur l'appareil). */
      onOffline?: () => void;
      refresh?: boolean;
    } = {},
  ) {
    startTransition(async () => {
      let res: ActionResult<T>;
      try {
        res = await action();
      } catch (err) {
        if (isNetworkFailure(err) && opts.onOffline) opts.onOffline();
        else toast.error("Connexion impossible. Vérifiez internet puis réessayez.");
        return;
      }
      if (!res.ok) {
        toast.error(res.error);
        opts.onError?.(res);
        return;
      }
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(res.data);
      if (opts.refresh !== false) router.refresh();
    });
  }
  return { pending, run };
}
