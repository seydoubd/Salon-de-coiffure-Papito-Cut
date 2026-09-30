"use client";
import { Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type FilterSelect = { name: string; placeholder: string; options: { value: string; label: string }[] };

/** Recherche + filtres synchronisés avec l'URL (pagination remise à zéro). */
export function FilterBar({
  searchPlaceholder,
  selects = [],
}: {
  searchPlaceholder?: string;
  selects?: FilterSelect[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  function set(next: Record<string, string | null>) {
    const sp = new URLSearchParams(params.toString());
    sp.delete("page");
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    startTransition(() => router.replace(`${pathname}?${sp.toString()}`, { scroll: false }));
  }

  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => set({ q: q.trim() || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = selects.some((s) => params.get(s.name)) || !!params.get("q");

  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center", pending && "opacity-70")}>
      {searchPlaceholder && (
        <div className="relative sm:w-72">
          <Search className="text-muted-foreground absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} className="pl-10" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {selects.map((s) => (
          <Select
            key={s.name}
            value={params.get(s.name) ?? "__all"}
            onValueChange={(v) => set({ [s.name]: v === "__all" ? null : v })}
          >
            <SelectTrigger className="sm:w-48" aria-label={s.placeholder}>
              <SelectValue placeholder={s.placeholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all">{s.placeholder}</SelectItem>
              {s.options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
      </div>
      {active && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setQ("");
            set(Object.fromEntries([...selects.map((s) => [s.name, null]), ["q", null]]));
          }}
        >
          <X /> Effacer les filtres
        </Button>
      )}
    </div>
  );
}
