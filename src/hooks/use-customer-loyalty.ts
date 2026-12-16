"use client";
import { useQuery } from "@tanstack/react-query";

export type PosLoyaltyDto = {
  enabled: boolean;
  stampsForReward: number;
  rewardCap: number;
  balance: number;
  rewards: number;
  stamps: number;
  toNext: number;
  referralPending: boolean;
  canSetReferrer: boolean;
};

/** Carte de fidélité du client sélectionné en caisse. */
export function useCustomerLoyalty(customerId: string | null | undefined) {
  return useQuery({
    queryKey: ["customers", customerId, "loyalty"],
    enabled: !!customerId,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/customers/${customerId}/loyalty`, { signal });
      if (!res.ok) throw new Error("Fidélité indisponible");
      return ((await res.json()) as { loyalty: PosLoyaltyDto }).loyalty;
    },
    staleTime: 0,
  });
}
