"use client";
import { Search } from "lucide-react";
import { useState } from "react";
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
import { useCustomerSearch, type CustomerHit } from "@/hooks/use-customer-search";
import { formatPhone, fullName } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Recherche d'un client du salon dans une fenêtre (ex. choix du parrain). */
export function CustomerSearchDialog({
  open,
  onOpenChange,
  title,
  description,
  excludeId,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Client à ne pas proposer (lui-même). */
  excludeId?: string;
  onPick: (c: CustomerHit) => void;
}) {
  const [query, setQuery] = useState("");
  const { data, isFetching, isError } = useCustomerSearch(query, open);
  const hits = (data?.customers ?? []).filter((c) => c.id !== excludeId);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setQuery("");
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3 pb-6">
          <div className="relative">
            <Search className="text-muted-foreground absolute top-1/2 left-3.5 size-5 -translate-y-1/2" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nom ou téléphone…"
              className="h-12 pl-11 text-base"
              data-testid="customer-search-input"
            />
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
            ) : hits.length ? (
              <ul className={cn("flex flex-col gap-1 transition-opacity", isFetching && "opacity-60")}>
                {hits.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        onPick(c);
                      }}
                      className="hover:bg-muted flex min-h-14 w-full flex-col justify-center rounded-[10px] px-3 py-2 text-left"
                      data-testid="customer-search-hit"
                    >
                      <span className="block truncate font-bold">{fullName(c)}</span>
                      <span className="text-muted-foreground block truncate text-sm">
                        {formatPhone(c.phone) || "Sans téléphone"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground py-6 text-center text-sm">
                {query ? "Aucun client trouvé." : "Aucun client enregistré."}
              </p>
            )}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
