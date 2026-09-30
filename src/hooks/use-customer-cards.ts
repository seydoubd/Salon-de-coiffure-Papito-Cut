"use client";
import { useQuery } from "@tanstack/react-query";

export type UsableCardDto = {
  id: string;
  name: string;
  remainingSessions: number;
  totalSessions: number;
  serviceIds: string[];
  expiresAt: string | null;
};

/** Cartes d'abonnement utilisables de la cliente sélectionnée en caisse. */
export function useCustomerCards(customerId: string | null | undefined) {
  return useQuery({
    queryKey: ["customers", customerId, "cards"],
    enabled: !!customerId,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/customers/${customerId}/cards`, { signal });
      if (!res.ok) throw new Error("Cartes indisponibles");
      return ((await res.json()) as { cards: UsableCardDto[] }).cards;
    },
    staleTime: 0,
  });
}
