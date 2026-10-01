import { z } from "zod";
import { uuid } from "./common";

export const OFFLINE_KINDS = ["sale", "expense", "ticket"] as const;
export type OfflineKind = (typeof OFFLINE_KINDS)[number];

/** Opération enregistrée sur l'appareil pendant une coupure, envoyée au retour d'internet. */
export const offlineOpSchema = z.object({
  id: uuid,
  kind: z.enum(OFFLINE_KINDS),
  /** Heure réelle de l'opération sur l'appareil (ISO). */
  createdAt: z.iso.datetime({ offset: true }),
  payload: z.unknown(),
});
export type OfflineOp = z.infer<typeof offlineOpSchema>;
