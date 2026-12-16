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
}) {
  try {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "inconnue";
    const ipHash = createHash("sha256").update(ip).digest("hex");
    const data = await db.transaction((tx) => joinLoyalty(tx, { ...input, ipHash }));
    return { ok: true as const, data };
  } catch (err) {
    return toActionError(err);
  }
}
