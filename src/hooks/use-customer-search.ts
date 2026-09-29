"use client";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue } from "react";

export type CustomerHit = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  lastVisitAt: string | null;
};

/** Recherche de clientes (nom ou téléphone), mise en cache par TanStack Query. */
export function useCustomerSearch(query: string, enabled = true) {
  const q = useDeferredValue(query.trim());
  return useQuery({
    queryKey: ["customers", "search", q],
    enabled,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/customers/search?q=${encodeURIComponent(q)}`, { signal });
      if (!res.ok) throw new Error("Recherche impossible");
      return (await res.json()) as { customers: CustomerHit[] };
    },
    placeholderData: (prev) => prev,
  });
}
