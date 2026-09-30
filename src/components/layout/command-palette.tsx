"use client";
import { Command } from "cmdk";
import { Search, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useCustomerSearch } from "@/hooks/use-customer-search";
import { formatPhone } from "@/lib/format";
import type { NavItem } from "@/lib/navigation";
import { NAV_ICONS } from "./app-shell";

/** Recherche globale (Ctrl/Cmd + K) : pages et clientes. */
export function CommandPalette({
  open,
  onOpenChange,
  nav,
  canSearchCustomers,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  nav: NavItem[];
  canSearchCustomers: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const { data } = useCustomerSearch(query, open && canSearchCustomers && query.trim().length >= 2);

  function go(href: string) {
    onOpenChange(false);
    setQuery("");
    router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:top-[20%] sm:max-w-xl sm:translate-y-0" hideClose>
        <DialogTitle className="sr-only">Recherche</DialogTitle>
        <Command shouldFilter={false} className="flex flex-col">
          <div className="border-border flex items-center gap-3 border-b px-5">
            <Search className="text-muted-foreground size-5" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Rechercher une page ou une cliente…"
              className="placeholder:text-muted-foreground/70 h-14 flex-1 bg-transparent text-base outline-none"
            />
            <kbd className="border-border text-muted-foreground hidden rounded border px-1.5 text-xs sm:block">
              Échap
            </kbd>
          </div>
          <Command.List className="max-h-[60vh] overflow-y-auto p-2">
            <Command.Empty className="text-muted-foreground p-6 text-center text-sm">Aucun résultat</Command.Empty>
            <Command.Group
              heading="Pages"
              className="[&_[cmdk-group-heading]]:kicker-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2"
            >
              {nav
                .filter((n) => n.label.toLowerCase().includes(query.trim().toLowerCase()))
                .map((n) => {
                  const Icon = NAV_ICONS[n.key];
                  return (
                    <Command.Item
                      key={n.key}
                      value={`page-${n.key}`}
                      onSelect={() => go(n.href)}
                      className="data-[selected=true]:bg-muted flex h-12 cursor-pointer items-center gap-3 rounded-[10px] px-3 text-[15px] font-semibold"
                    >
                      <Icon className="text-muted-foreground size-5" />
                      {n.label}
                    </Command.Item>
                  );
                })}
            </Command.Group>
            {canSearchCustomers && (data?.customers.length ?? 0) > 0 && (
              <Command.Group
                heading="Clientes"
                className="[&_[cmdk-group-heading]]:kicker-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2"
              >
                {data!.customers.map((c) => (
                  <Command.Item
                    key={c.id}
                    value={`client-${c.id}`}
                    onSelect={() => go(`/clients/${c.id}`)}
                    className="data-[selected=true]:bg-muted flex h-12 cursor-pointer items-center gap-3 rounded-[10px] px-3 text-[15px]"
                  >
                    <UserRound className="text-muted-foreground size-5" />
                    <span className="font-semibold">
                      {c.firstName} {c.lastName}
                    </span>
                    <span className="text-muted-foreground ml-auto text-sm">{formatPhone(c.phone)}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
