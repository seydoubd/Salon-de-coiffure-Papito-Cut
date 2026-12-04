"use client";
import { Package, Search, ShoppingCart, Ticket, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useCustomerCards } from "@/hooks/use-customer-cards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { formatDuration, formatNumber } from "@/lib/format";
import type { CheckoutMethod } from "@/lib/domain/constants";
import { cn } from "@/lib/utils";
import { ApprovalProvider } from "./approval";
import { CartPanel } from "./cart-panel";
import { PaymentDialog } from "./payment-dialog";
import {
  useCart,
  type CartLine,
  type SavedCart,
  type HomeDraft,
  type PosCardPlan,
  type PosCustomer,
  type PosEmployee,
  type PosProduct,
  type PosService,
} from "./use-cart";

const RECENT_TAB = "__recent";
const CARDS_TAB = "__cards";
const PRODUCTS_TAB = "__products";
/** Panier en cours conservé sur l'appareil : il survit à un changement de page. */
const CART_STORAGE_KEY = "papito:caisse:panier";
const CART_MAX_AGE_MS = 24 * 3600 * 1000;

export type PosInitial = {
  customer: PosCustomer | null;
  lines: CartLine[];
  appointmentId: string | null;
  queueTicketId?: string | null;
  home?: HomeDraft;
} | null;

export function PosTerminal({
  categories,
  services,
  recentServiceIds = [],
  plans,
  products = [],
  employees,
  currency,
  tz,
  drawer,
  initial,
  homeTravelFee,
  needsApproval = false,
}: {
  categories: { id: string; name: string; color: string }[];
  services: PosService[];
  /** Prestations vendues récemment (la plus récente d'abord) : onglet « Récentes ». */
  recentServiceIds?: string[];
  plans: PosCardPlan[];
  /** Articles de la boutique (onglet Produits). */
  products?: PosProduct[];
  employees: PosEmployee[];
  currency: string;
  tz: string;
  /** Barre du tiroir-caisse (espèces, entrées/sorties, fermeture). */
  drawer: ReactNode;
  initial: PosInitial;
  /** Frais de déplacement proposés pour une prestation à domicile. */
  homeTravelFee: number;
  /** Compte caissier : réduction et prix modifié demandent le code PIN d'un responsable. */
  needsApproval?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const cart = useCart(initial ?? undefined);
  const [category, setCategory] = useState<string>(RECENT_TAB);
  const [query, setQuery] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<CheckoutMethod>("CASH");
  const [payLater, setPayLater] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const completedRef = useRef(false);
  const { dispatch } = cart;
  const restoredRef = useRef(false);

  // Restaure le panier non validé (sauf si la caisse est ouverte depuis un rendez-vous ou la file d'attente).
  useEffect(() => {
    if (!initial) {
      try {
        const raw = window.localStorage.getItem(CART_STORAGE_KEY);
        const saved = raw ? (JSON.parse(raw) as { savedAt: number; cart: SavedCart }) : null;
        if (saved && Date.now() - saved.savedAt < CART_MAX_AGE_MS && Array.isArray(saved.cart?.lines)) {
          dispatch({ type: "reset", initial: saved.cart });
        }
      } catch {
        // Stockage indisponible ou données illisibles : on repart d'un panier vide.
      }
    }
    restoredRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sauvegarde à chaque modification (jamais le code PIN) ; un panier vide efface la sauvegarde.
  const { lines, customer, discount, appointmentId, queueTicketId, home, saleDate } = cart.state;
  useEffect(() => {
    if (!restoredRef.current) return;
    try {
      if (!lines.length && !customer) window.localStorage.removeItem(CART_STORAGE_KEY);
      else {
        const saved: SavedCart = { lines, customer, discount, appointmentId, queueTicketId, home, saleDate };
        window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), cart: saved }));
      }
    } catch {
      // Stockage plein ou désactivé : le panier reste en mémoire.
    }
  }, [lines, customer, discount, appointmentId, queueTicketId, home, saleDate]);
  const categoryColor = useMemo(() => new Map(categories.map((c) => [c.id, c.color])), [categories]);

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

  // Prestations récentes ; sans historique (nouveau salon), toutes les prestations.
  const recentServices = useMemo(() => {
    const byId = new Map(services.map((s) => [s.id, s]));
    const list = recentServiceIds.map((id) => byId.get(id)).filter((s): s is PosService => !!s);
    return list.length ? list : services;
  }, [services, recentServiceIds]);

  // Une recherche porte toujours sur tout le catalogue, quel que soit l'onglet.
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (q) return services.filter((s) => s.name.toLowerCase().includes(q));
    if (category === CARDS_TAB || category === PRODUCTS_TAB) return [];
    if (category === RECENT_TAB) return recentServices;
    return services.filter((s) => s.categoryId === category);
  }, [services, recentServices, category, q]);
  const visiblePlans = useMemo(() => {
    if (q) return plans.filter((p) => p.name.toLowerCase().includes(q));
    return category === CARDS_TAB ? plans : [];
  }, [plans, category, q]);

  const visibleProducts = useMemo(() => {
    if (q) return products.filter((p) => p.name.toLowerCase().includes(q));
    return category === PRODUCTS_TAB ? products : [];
  }, [products, category, q]);

  const countByService = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of cart.state.lines) {
      const id = l.serviceId ?? l.cardPlanId ?? l.productId!;
      m.set(id, (m.get(id) ?? 0) + l.quantity);
    }
    return m;
  }, [cart.state.lines]);

  function add(s: PosService) {
    dispatch({ type: "add", service: s, employeeId: employees.length === 1 ? employees[0].id : null });
    setPressed(s.id);
    setTimeout(() => setPressed((p) => (p === s.id ? null : p)), 180);
  }

  const { data: customerCards = [] } = useCustomerCards(cart.state.customer?.id);

  /**
   * Forfait touché en caisse. Si le client a déjà ce forfait avec des séances restantes,
   * on décompte une séance (prestation à 0) au lieu de lui faire payer un nouveau forfait.
   */
  function tapPlan(p: PosCardPlan) {
    const usedInCart = (cardId: string) =>
      cart.state.lines.filter((l) => l.customerCardId === cardId).reduce((a, l) => a + l.quantity, 0);
    const card = customerCards.find((c) => c.planId === p.id && c.remainingSessions - usedInCart(c.id) > 0);
    if (!card) {
      dispatch({ type: "addPlan", plan: p });
      return;
    }
    const sellNew = { label: "Vendre un nouveau forfait", onClick: () => dispatch({ type: "addPlan", plan: p }) };
    const covered = services.filter((s) => card.serviceIds.length === 0 || card.serviceIds.includes(s.id));
    if (covered.length === 1) {
      add(covered[0]);
      const left = card.remainingSessions - usedInCart(card.id) - 1;
      toast.success(`Séance décomptée sur « ${card.name} »`, {
        description: `Rien à encaisser · ${left} séance${left > 1 ? "s" : ""} restante${left > 1 ? "s" : ""} après celle-ci.`,
        action: sellNew,
      });
      return;
    }
    setCategory(RECENT_TAB);
    toast(`${cart.state.customer?.firstName ?? "Ce client"} a déjà « ${card.name} »`, {
      description: "Touchez la prestation réalisée : la séance sera décomptée, sans encaisser le forfait.",
      action: sellNew,
    });
  }

  function checkout() {
    setPayLater(false);
    setCartOpen(false);
    setPayOpen(true);
  }

  function checkoutLater() {
    setPayLater(true);
    setCartOpen(false);
    setPayOpen(true);
  }

  function onPaymentDialogChange(v: boolean) {
    setPayOpen(v);
    // Fermeture après une vente réussie : caisse vide immédiatement.
    if (!v && completedRef.current) {
      completedRef.current = false;
      dispatch({ type: "reset" });
      setPayMethod("CASH");
      if (initial?.appointmentId || initial?.queueTicketId) router.replace("/caisse");
    }
  }
  const panel = (
    <CartPanel
      cart={cart}
      employees={employees}
      currency={currency}
      tz={tz}
      homeTravelFee={homeTravelFee}
      method={payMethod}
      onMethodChange={setPayMethod}
      onCheckout={checkout}
      onCheckoutLater={checkoutLater}
    />
  );

  return (
    <ApprovalProvider needsApproval={needsApproval}>
      <div className="grid h-[calc(100dvh-3.5rem)] grid-cols-1 md:grid-cols-[minmax(0,1fr)_360px] lg:h-dvh xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Catalogue */}
        <section className="flex min-h-0 flex-col">
          <div className="border-border bg-background flex flex-col gap-3 border-b px-4 pt-4 pb-3 sm:px-6 lg:pt-6">
            <div className="flex flex-col gap-2">
              <h1 className="shrink-0 text-2xl font-bold tracking-[-0.02em] whitespace-nowrap">Nouvelle vente</h1>
              {drawer}
            </div>
            <div className="relative">
              <Search className="text-muted-foreground absolute top-1/2 left-3.5 size-5 -translate-y-1/2" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  products.length ? "Rechercher une prestation ou un produit…" : "Rechercher une prestation…"
                }
                className="h-12 pr-10 pl-11 text-base"
              />
              {query && (
                <button
                  className="hover:bg-muted absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full"
                  onClick={() => setQuery("")}
                  aria-label="Effacer la recherche"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <div
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6"
              role="tablist"
              aria-label="Catégories"
            >
              {[
                { id: RECENT_TAB, name: "Récentes", color: null as string | null },
                ...categories,
                ...(plans.length ? [{ id: CARDS_TAB, name: "Forfaits", color: null }] : []),
                ...(products.length ? [{ id: PRODUCTS_TAB, name: "Produits", color: null }] : []),
              ].map((c) => (
                <button
                  key={c.id}
                  role="tab"
                  aria-selected={category === c.id}
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    "flex h-11 shrink-0 items-center gap-2 rounded-[10px] border px-5 text-sm font-bold tracking-[0.06em] uppercase transition active:scale-95",
                    category === c.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {c.color && (
                    <span
                      className="size-2.5 shrink-0 rounded-full ring-2 ring-white/70"
                      style={{ background: c.color }}
                      aria-hidden
                    />
                  )}
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-28 sm:px-6 md:pb-6">
            {visiblePlans.length > 0 && (
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
                {visiblePlans.map((p) => {
                  const count = countByService.get(p.id) ?? 0;
                  return (
                    <button
                      key={p.id}
                      onClick={() => tapPlan(p)}
                      className={cn(
                        "rounded-asym-sm bg-primary text-primary-foreground relative flex min-h-[132px] flex-col justify-between border-2 p-4 text-left transition active:scale-[0.96]",
                        count > 0 ? "border-brand" : "border-transparent",
                      )}
                      data-testid="plan-tile"
                    >
                      {count > 0 && (
                        <span className="bg-brand absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full text-sm font-extrabold text-white">
                          {count}
                        </span>
                      )}
                      <span className="text-brand flex items-center gap-1.5 pr-7 text-[11px] font-bold tracking-[0.12em] uppercase">
                        <Ticket className="size-3.5" /> Forfait · {p.sessions} séances
                      </span>
                      <span className="text-[15px] leading-tight font-extrabold uppercase">{p.name}</span>
                      <span className="tabular text-xl font-extrabold tracking-[-0.02em]">
                        {formatNumber(p.price)} <span className="text-xs font-bold opacity-55">F</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {visibleProducts.length > 0 && (
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
                {visibleProducts.map((p) => {
                  const count = countByService.get(p.id) ?? 0;
                  return (
                    <button
                      key={p.id}
                      onClick={() => dispatch({ type: "addProduct", product: p })}
                      className={cn(
                        "rounded-asym-sm bg-card relative flex min-h-[132px] flex-col justify-between border-2 p-4 text-left shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition active:scale-[0.96]",
                        count > 0 ? "border-brand" : "hover:border-border border-transparent",
                      )}
                      data-testid="product-tile"
                    >
                      {p.categoryColor && (
                        <span
                          className="absolute inset-y-4 left-0 w-1 rounded-r-full"
                          style={{ background: p.categoryColor }}
                          aria-hidden
                        />
                      )}
                      {count > 0 && (
                        <span className="bg-brand absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full text-sm font-extrabold text-white">
                          {count}
                        </span>
                      )}
                      <span className="text-muted-foreground flex items-center gap-1.5 pr-7 text-[11px] font-bold tracking-[0.12em] uppercase">
                        <Package className="size-3.5" /> Produit
                      </span>
                      <span className="text-[15px] leading-tight font-extrabold tracking-[0.02em] uppercase">
                        {p.name}
                      </span>
                      <span>
                        <span className="tabular block text-xl font-extrabold tracking-[-0.02em]">
                          {formatNumber(p.price)} <span className="text-xs font-bold opacity-55">F</span>
                        </span>
                        <span
                          className={cn(
                            "text-xs font-semibold",
                            p.stock <= 0 || count > p.stock ? "text-warning" : "text-muted-foreground",
                          )}
                        >
                          {p.stock <= 0 ? "Stock épuisé" : `${p.stock} en stock`}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {category === PRODUCTS_TAB && products.length > 0 && visibleProducts.length === 0 && (
              <p className="text-muted-foreground py-16 text-center text-sm">Aucun produit trouvé.</p>
            )}
            {!q && (category === CARDS_TAB || category === PRODUCTS_TAB) ? null : visible.length === 0 &&
              visiblePlans.length === 0 &&
              visibleProducts.length === 0 ? (
              <div className="text-muted-foreground py-16 text-center">
                <p className="text-foreground text-[15px] font-semibold">Aucune prestation trouvée</p>
                <p className="mt-1 text-sm">
                  {services.length === 0 ? (
                    <>
                      Ajoutez vos prestations dans{" "}
                      <Link href="/prestations" className="text-brand font-semibold underline">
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
                        "rounded-asym-sm bg-card relative flex min-h-[132px] flex-col justify-between border-2 p-4 text-left shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition active:scale-[0.96]",
                        count > 0 ? "border-brand" : "hover:border-border border-transparent",
                        pressed === s.id && "animate-pop bg-brand-soft/60",
                      )}
                      data-testid="service-tile"
                    >
                      {s.categoryId && categoryColor.has(s.categoryId) && (
                        <span
                          className="absolute inset-y-4 left-0 w-1 rounded-r-full"
                          style={{ background: categoryColor.get(s.categoryId) }}
                          aria-hidden
                        />
                      )}
                      {count > 0 && (
                        <span className="bg-brand absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full text-sm font-extrabold text-white">
                          {count}
                        </span>
                      )}
                      <span className="pr-7 text-[15px] leading-tight font-extrabold tracking-[0.02em] uppercase">
                        {s.name}
                      </span>
                      <span>
                        <span className="tabular block text-xl font-extrabold tracking-[-0.02em]">
                          {formatNumber(s.price)} <span className="text-xs font-bold opacity-55">F</span>
                        </span>
                        <span className="text-muted-foreground text-xs font-semibold">
                          {formatDuration(s.durationMinutes)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Panier (tablette / ordinateur) */}
        <aside className="border-border bg-background hidden min-h-0 border-l md:block">{panel}</aside>

        {/* Barre panier (smartphone) */}
        <div className="border-border bg-card/95 fixed inset-x-0 bottom-0 z-30 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
          <Button
            size="xl"
            className="w-full justify-between px-5 text-base"
            onClick={() => setCartOpen(true)}
            data-testid="mobile-cart"
          >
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
            <div className="bg-border mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full" />
            {panel}
          </SheetContent>
        </Sheet>

        <PaymentDialog
          open={payOpen}
          initialMethod={payMethod}
          startLater={payLater}
          onOpenChange={onPaymentDialogChange}
          cart={cart}
          employees={employees}
          currency={currency}
          onCompleted={() => {
            completedRef.current = true;
            // Soldes de cartes et historique client à jour pour la vente suivante.
            // Hors ligne, un rafraîchissement ferait quitter l'écran de caisse : on attend le retour d'internet.
            if (!navigator.onLine) return;
            void queryClient.invalidateQueries({ queryKey: ["customers"] });
            router.refresh();
          }}
        />
      </div>
    </ApprovalProvider>
  );
}
