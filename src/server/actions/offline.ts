"use server";
import type { OfflineOp } from "@/lib/validators/offline";
import { applyOfflineOp } from "@/server/services/offline";
import { runAction } from "./run";

/** Envoie au serveur une opération enregistrée sur l'appareil pendant une coupure. */
export async function syncOfflineOpAction(op: OfflineOp) {
  return runAction(null, async (ctx) => {
    const r = await applyOfflineOp(ctx, op);
    return { id: r.id };
  });
}
