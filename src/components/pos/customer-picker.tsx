"use client";
import { Search, UserPlus, UserRound, X } from "lucide-react";
import { useState } from "react";
import { CustomerForm } from "@/components/customers/customer-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCustomerSearch } from "@/hooks/use-customer-search";
import { formatDate, formatPhone, fullName } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PosCustomer } from "./use-cart";

/** Bloc « Cliente » de la caisse : rechercher, créer rapidement ou continuer sans cliente. */
export function CustomerPicker({
  customer,
  onChange,
  tz,
  optional = true,
}: {
  customer: PosCustomer | null;
  onChange: (c: PosCustomer | null) => void;
  tz: string;
  optional?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const { data, isFetching, isError } = useCustomerSearch(query, open && !creating);

  function select(c: PosCustomer | null) {
    onChange(c);
    setOpen(false);
    setCreating(false);
    setQuery("");
  }

  return (
    <>
      {customer ? (
        <div className="rounded-asym-sm border-border bg-card flex items-center gap-3 border p-3">
          <span className="bg-brand-soft text-brand-deep grid size-11 shrink-0 place-items-center rounded-full">
            <UserRound className="size-5" />
          </span>
          <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(true)}>
            <div className="truncate text-[15px] font-bold">{fullName(customer)}</div>
            <div className="text-muted-foreground truncate text-sm">
              {formatPhone(customer.phone) || "Sans téléphone"}
              {customer.lastVisitAt && <> · Dernière visite : {formatDate(customer.lastVisitAt, "d MMMM", tz)}</>}
            </div>
          </button>
          <Button variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Retirer la cliente">
            <X />
          </Button>
        </div>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="rounded-asym-sm border-input bg-card text-muted-foreground hover:border-brand hover:text-foreground flex h-14 w-full items-center gap-3 border border-dashed px-4 text-left text-[15px] font-semibold transition"
        >
          <Search className="size-5" />
          Rechercher une cliente
          {optional && <span className="ml-auto text-xs font-medium italic">facultatif</span>}
        </button>
      )}

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) setCreating(false);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{creating ? "Nouvelle cliente" : "Choisir une cliente"}</DialogTitle>
            <DialogDescription>
              {creating ? "Seul le prénom est obligatoire." : "Recherchez par nom ou numéro de téléphone."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-6">
            {creating ? (
              <CustomerForm
                compact
                defaultValues={/^\+?[\d\s]+$/.test(query) ? { phone: query } : { firstName: query }}
                submitLabel="Créer et sélectionner"
                onSaved={(c) => select(c)}
              />
            ) : (
              <div className="flex flex-col gap-3">
                <div className="relative">
                  <Search className="text-muted-foreground absolute top-1/2 left-3.5 size-5 -translate-y-1/2" />
                  <Input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Nom ou téléphone…"
                    className="h-12 pl-11 text-base"
                  />
                </div>
                <div className="flex gap-2">
                  <Button variant="brand" className="flex-1" onClick={() => setCreating(true)}>
                    <UserPlus /> Nouvelle cliente
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => select(null)}>
                    Sans cliente
                  </Button>
                </div>
                <div className="min-h-40">
                  {isError ? (
                    <p className="text-destructive py-6 text-center text-sm font-semibold">
                      La recherche a échoué. Réessayez.
                    </p>
                  ) : !data && isFetching ? (
                    <div className="flex flex-col gap-2 pt-1">
                      {[0, 1, 2].map((i) => (
                        <Skeleton key={i} className="h-14" />
                      ))}
                    </div>
                  ) : data?.customers.length ? (
                    <ul className={cn("flex flex-col gap-1 transition-opacity", isFetching && "opacity-60")}>
                      {data.customers.map((c) => (
                        <li key={c.id}>
                          <button
                            onClick={() => select(c)}
                            className="hover:bg-muted flex min-h-14 w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left"
                          >
                            <span className="bg-muted grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold">
                              {c.firstName[0]}
                              {c.lastName[0] ?? ""}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-bold">{fullName(c)}</span>
                              <span className="text-muted-foreground block truncate text-sm">
                                {formatPhone(c.phone) || "Sans téléphone"}
                                {c.lastVisitAt && <> · {formatDate(c.lastVisitAt, "d MMM yyyy", tz)}</>}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground py-6 text-center text-sm">
                      {query ? "Aucune cliente trouvée." : "Aucune cliente enregistrée."}
                    </p>
                  )}
                </div>
              </div>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}
