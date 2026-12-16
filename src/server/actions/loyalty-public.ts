"use server";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { db } from "@/server/db";
import { toActionError } from "./run";
import { joinLoyalty } from "@/server/services/loyalty";

/** Inscription depuis le QR du comptoir : sans compte, limitée par appareil. */
export async function joinLoyaltyAction(input: {
  salonId: string;
  firstName: string;
  phone: string;
  consent: boolean;
  website?: string;
  /** Code du parrain lu dans le lien (`?parrain=`). */
  referralCode?: string;
}) {
  try {
    const h = await headers();
    // Sur Vercel, ces en-têtes sont posés par la plateforme (non falsifiables par le client).
    const ip = h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
    const ipHash = createHash("sha256").update(ip).digest("hex");
    const data = await db.transaction((tx) => joinLoyalty(tx, { ...input, ipHash }));
    return { ok: true as const, data };
  } catch (err) {
    return toActionError(err);
  }
}
