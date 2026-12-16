import type { ReferralSide } from "@/lib/domain/referral";
import { loyaltyEntries } from "@/server/db/schema";
import type { ServiceContext } from "./context";

export type EntryKind = (typeof loyaltyEntries.$inferInsert)["kind"];

/** Écrit une ligne du carnet de fidélité (jamais modifiée ni supprimée ensuite). */
export async function addEntry(
  ctx: ServiceContext,
  v: {
    customerId: string;
    delta: number;
    kind: EntryKind;
    occurredAt: Date;
    saleId?: string | null;
    note?: string | null;
    referralCustomerId?: string | null;
    referralSide?: ReferralSide | null;
  },
) {
  await ctx.db.insert(loyaltyEntries).values({
    salonId: ctx.salonId,
    customerId: v.customerId,
    delta: v.delta,
    kind: v.kind,
    saleId: v.saleId ?? null,
    note: v.note ?? null,
    referralCustomerId: v.referralCustomerId ?? null,
    referralSide: v.referralSide ?? null,
    createdById: ctx.userId,
    occurredAt: v.occurredAt,
  });
}
