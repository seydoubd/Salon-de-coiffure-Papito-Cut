"use client";
import { BookOpenCheck, Search, ShoppingCart, Ticket, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { formatDuration, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CartPanel } from "./cart-panel";
import { PaymentDialog } from "./payment-dialog";
import { useCart, type CartLine, type PosCardPlan, type PosCustomer, type PosEmployee, type PosService } from "./use-cart";

const CARDS_TAB = "__cards";

export type PosInitial = { customer: PosCustomer | null; lines: CartLine[]; appointmentId: string | null } | null;

export function PosTerminal({
  categories,
  services,
  plans,
  employees,
  currency,
  tz,
  cashLabel,
  initial,
}: {
  categories: { id: string; name: string }[];
  services: PosService[];
  plans: PosCardPlan[];
  employees: PosEmployee[];
  currency: string;
  tz: string;
  cashLabel: string;
  initial: PosInitial;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const cart = useCart(initial ?? undefined);
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const completedRef = useRef(false);
  const { dispatch } = cart;

  // F2 : nouvelle vente (panier vidé).
  useEffect(() => {
    const onNew = () => {
      setPayOpen(false);
      dispatch({ type: "reset" });
      setQuery("");
    };
    window.addEventListener("pos:new-sale", onNew);
    return () => window.removeEventListener("pos:new-sale", onNew);
  }, [dispatch]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (category === CARDS_TAB) return [];
    return services.filter(
      (s) => (category === "all" || s.categoryId === category) && (!q || s.name.toLowerCase().includes(q)),
    );
  }, [services, category, query]);
  const visiblePlans = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (category !== CARDS_TAB && (category !== "all" || !q)) return [];
    return plans.filter((p) => !q || p.name.toLowerCase().includes(q));
  }, [plans, category, query]);

  const countByService = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of cart.state.lines) {
      const id = l.serviceId ?? l.cardPlanId!;
      m.set(id, (m.get(id) ?? 0) + l.quantity);
    }
    return m;
  }, [cart.state.lines]);

  function add(s: PosService) {
    dispatch({ type: "add", service: s, employeeId: employees.length === 1 ? employees[0].id : null });
    setPressed(s.id);
    setTimeout(() => setPressed((p) => (p === s.id ? null : p)), 180);
  }

  function checkout() {
    setCartOpen(false);
    setPayOpen(true);
  }

  function onPaymentDialogChange(v: boolean) {
    setPayOpen(v);
    // Fermeture après une vente réussie : caisse vide immédiatement.
    if (!v && completedRef.current) {
      completedRef.current = false;
      dispatch({ type: "reset" });
      if (initial?.appointmentId) router.replace("/caisse");
    }
  }
  const panel = (
    <CartPanel cart={cart} employees={employees} currency={currency} tz={tz} onCheckout={checkout} />
  );

  return (
    <div className="grid h-[calc(100dvh-3.5rem)] grid-cols-1 md:grid-cols-[minmax(0,1fr)_360px] lg:h-dvh xl:grid-cols-[minmax(0,1fr)_420px]">
      {/* Catalogue */}
      <section className="flex min-h-0 flex-col">
        <div className="flex flex-col gap-3 border-b border-border bg-background px-4 pb-3 pt-4 sm:px-6 lg:pt-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="kicker">Caisse ouverte · {cashLabel}</div>
              <h1 className="text-2xl font-bold tracking-[-0.02em]">Nouvelle vente</h1>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/caisse/journal">
                <BookOpenCheck /> <span className="hidden sm:inline">Caisse physique</span>
              </Link>
            </Button>
          </div>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une prestation…"
              className="h-12 pl-11 pr-10 text-base"
            />
            {query && (
              <button className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full hover:bg-muted" onClick={() => setQuery("")} aria-label="Effacer la recherche">
                <X className="size-4" />
              </button>
            )}
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6" role="tablist" aria-label="Catégories">
            {[{ id: "all", name: "Toutes" }, ...categories, ...(plans.length ? [{ id: CARDS_TAB, name: "Forfaits" }] : [])].map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={category === c.id}
                onClick={() => setCategory(c.id)}
                className={cn(
                  "h-11 shrink-0 rounded-[10px] border px-5 text-sm font-bold uppercase tracking-[0.06em] transition active:scale-95",
                  category === c.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-28 pt-4 sm:px-6 md:pb-6">
          {visiblePlans.length > 0 && (
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
              {visiblePlans.map((p) => {
                const count = countByService.get(p.id) ?? 0;
                return (
                  <button
                    key={p.id}
                    onClick={() => dispatch({ type: "addPlan", plan: p })}
                    className={cn(
                      "relative flex min-h-[132px] flex-col justify-between rounded-asym-sm border-2 bg-primary p-4 text-left text-primary-foreground transition active:scale-[0.96]",
                      count > 0 ? "border-brand" : "border-transparent",
                    )}
                    data-testid="plan-tile"
                  >
                    {count > 0 && (
                      <span className="absolute right-2.5 top-2.5 grid size-7 place-items-center rounded-full bg-brand text-sm font-extrabold text-white">
                        {count}
                      </span>
                    )}
                    <span className="flex items-center gap-1.5 pr-7 text-[11px] font-bold uppercase tracking-[0.12em] text-brand">
                      <Ticket className="size-3.5" /> Forfait · {p.sessions} séances
                    </span>
                    <span className="text-[15px] font-extrabold uppercase leading-tight">{p.name}</span>
                    <span className="tabular text-xl font-extrabold tracking-[-0.02em]">
                      {formatNumber(p.price)} <span className="text-xs font-bold opacity-55">F</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {category === CARDS_TAB ? null : visible.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              <p className="text-[15px] font-semibold text-foreground">Aucune prestation trouvée</p>
              <p className="mt-1 text-sm">
                {services.length === 0 ? (
                  <>
                    Ajoutez vos prestations dans{" "}
                    <Link href="/prestations" className="font-semibold text-brand underline">
                      Prestations
                    </Link>
                    .
                  </>
                ) : (
                  "Modifiez la recherche ou la catégorie."
                )}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
              {visible.map((s) => {
                const count = countByService.get(s.id) ?? 0;
                return (
                  <button
                    key={s.id}
                    onClick={() => add(s)}
                    className={cn(
                      "relative flex min-h-[132px] flex-col justify-between rounded-asym-sm border-2 bg-card p-4 text-left shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition active:scale-[0.96]",
                      count > 0 ? "border-brand" : "border-transparent hover:border-border",
                      pressed === s.id && "animate-pop bg-brand-soft/60",
                    )}
                    data-testid="service-tile"
                  >
                    {count > 0 && (
                      <span className="absolute right-2.5 top-2.5 grid size-7 place-items-center rounded-full bg-brand text-sm font-extrabold text-white">
                        {count}
                      </span>
                    )}
                    <span className="pr-7 text-[15px] font-extrabold uppercase leading-tight tracking-[0.02em]">{s.name}</span>
                    <span>
                      <span className="tabular block text-xl font-extrabold tracking-[-0.02em]">
                        {formatNumber(s.price)} <span className="text-xs font-bold opacity-55">F</span>
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground">{formatDuration(s.durationMinutes)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Panier (tablette / ordinateur) */}
      <aside className="hidden min-h-0 border-l border-border bg-background md:block">{panel}</aside>

      {/* Barre panier (smartphone) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        <Button size="xl" className="w-full justify-between px-5 text-base" onClick={() => setCartOpen(true)} data-testid="mobile-cart">
          <span className="flex items-center gap-2">
            <ShoppingCart /> Panier
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-sm">{cart.itemCount}</span>
          </span>
          <span className="tabular">
            {formatNumber(cart.totals.total)} {currency}
          </span>
        </Button>
      </div>
      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent side="bottom" className="h-[92dvh] p-0">
          <SheetTitle className="sr-only">Panier</SheetTitle>
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border" />
          {panel}
        </SheetContent>
      </Sheet>

      <PaymentDialog
        open={payOpen}
        onOpenChange={onPaymentDialogChange}
        cart={cart}
        employees={employees}
        currency={currency}
        onCompleted={() => {
          completedRef.current = true;
          // Soldes de cartes et historique client à jour pour la vente suivante.
          void queryClient.invalidateQueries({ queryKey: ["customers"] });
          router.refresh();
        }}
      />
    </div>
  );
}
