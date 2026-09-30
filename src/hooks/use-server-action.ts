"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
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
      refresh?: boolean;
    } = {},
  ) {
    startTransition(async () => {
      const res = await action();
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
