"use client";

import {
  BarChart3,
  BellRing,
  CalendarDays,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Scissors,
  Settings,
  ShoppingBag,
  Ticket,
  Sparkles,
  Users,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ROLE_LABELS, type Role } from "@/lib/domain/constants";
import { MOBILE_TABS, type NavItem, type NavKey } from "@/lib/navigation";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/server/actions/auth";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { CommandPalette } from "./command-palette";
import { OfflineProvider, useOffline } from "./offline-sync";

export const NAV_ICONS: Record<NavKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  pos: ShoppingBag,
  sales: Receipt,
  appointments: CalendarDays,
  queue: Ticket,
  customers: Users,
  reminders: BellRing,
  employees: UserRound,
  services: Scissors,
  stock: Package,
  expenses: Wallet,
  accounting: Landmark,
  reports: BarChart3,
  settings: Settings,
};

type Props = {
  nav: NavItem[];
  user: { id: string; fullName: string; role: Role };
  salonName: string;
  canSearchCustomers: boolean;
  children: React.ReactNode;
};

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

export function AppShell({ nav, user, salonName, canSearchCustomers, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const hasPos = nav.some((n) => n.key === "pos");

  // Raccourcis clavier globaux : F2 nouvelle vente, Ctrl/Cmd+K recherche.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F2" && hasPos) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("pos:new-sale"));
        if (!pathname.startsWith("/caisse")) router.push("/caisse");
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasPos, pathname, router]);

  // Referme le menu mobile à chaque changement de page.
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  const tabs = MOBILE_TABS.map((k) => nav.find((n) => n.key === k)).filter((n): n is NavItem => !!n);
  const isPos = pathname.startsWith("/caisse") && pathname === "/caisse";

  return (
    <OfflineProvider user={user}>
      <div className="min-h-dvh lg:pl-[248px]">
        {/* Barre latérale (ordinateur / tablette paysage) */}
        <aside className="bg-primary text-primary-foreground fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col px-4 py-6 lg:flex">
          <Brand salonName={salonName} />
          <nav className="mt-8 flex flex-1 flex-col gap-1 overflow-y-auto">
            {nav.map((item) => (
              <SidebarLink key={item.key} item={item} active={isActive(pathname, item.href)} />
            ))}
          </nav>
          <UserBlock user={user} />
        </aside>

        {/* En-tête mobile */}
        <header className="border-border bg-background/90 sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 backdrop-blur lg:hidden">
          <Link href="/" className="flex items-center gap-2">
            <LogoMark />
            <span className="max-w-[55vw] truncate text-[15px] font-extrabold tracking-tight">{salonName}</span>
          </Link>
          <button
            onClick={() => setMenuOpen(true)}
            className="hover:bg-muted grid size-11 place-items-center rounded-[10px]"
            aria-label="Ouvrir le menu"
          >
            <Menu className="size-6" />
          </button>
        </header>

        <main
          className={cn(
            "mx-auto w-full",
            isPos ? "" : "max-w-[1400px] px-4 pt-5 pb-28 sm:px-6 lg:px-10 lg:pt-8 lg:pb-12",
          )}
        >
          {children}
        </main>

        {/* Barre inférieure mobile */}
        {!isPos && (
          <nav className="border-border bg-card/95 fixed inset-x-0 bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
            <div className="mx-auto flex h-16 max-w-md items-stretch justify-around px-2">
              {tabs.map((item) => {
                const Icon = NAV_ICONS[item.key];
                const active = isActive(pathname, item.href);
                if (item.key === "pos") {
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      className="flex flex-1 items-center justify-center"
                      aria-label="Caisse"
                    >
                      <span className="bg-brand shadow-brand/30 ring-background -mt-7 grid size-16 place-items-center rounded-full text-white shadow-lg ring-4">
                        <Icon className="size-7" />
                      </span>
                    </Link>
                  );
                }
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    className={cn(
                      "flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold",
                      active ? "text-brand" : "text-muted-foreground",
                    )}
                  >
                    <Icon className="size-6" />
                    {item.key === "dashboard" ? "Accueil" : item.label}
                  </Link>
                );
              })}
              <button
                onClick={() => setMenuOpen(true)}
                className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold"
              >
                <Menu className="size-6" />
                Menu
              </button>
            </div>
          </nav>
        )}

        {/* Menu complet mobile */}
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="bg-primary text-primary-foreground px-4 py-6">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <Brand salonName={salonName} />
            <nav className="mt-6 flex flex-1 flex-col gap-1 overflow-y-auto">
              {nav.map((item) => (
                <SidebarLink key={item.key} item={item} active={isActive(pathname, item.href)} />
              ))}
            </nav>
            <UserBlock user={user} />
          </SheetContent>
        </Sheet>

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          nav={nav}
          canSearchCustomers={canSearchCustomers}
        />
      </div>
    </OfflineProvider>
  );
}

function LogoMark({ inverted = false }: { inverted?: boolean }) {
  return (
    <span
      className={cn(
        "grid size-9 place-items-center rounded-[14px_3px_3px_3px]",
        inverted ? "bg-brand text-white" : "bg-primary text-primary-foreground",
      )}
    >
      <Sparkles className="size-[18px]" />
    </span>
  );
}

function Brand({ salonName }: { salonName: string }) {
  return (
    <Link href="/" className="flex items-center gap-3 px-2">
      <LogoMark inverted />
      <div className="min-w-0">
        <div className="truncate text-[15px] font-extrabold tracking-tight">{salonName}</div>
        <div className="text-brand text-[10px] font-bold tracking-[0.16em] uppercase">Caisse · Gestion</div>
      </div>
    </Link>
  );
}

function SidebarLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = NAV_ICONS[item.key];
  return (
    <Link
      href={item.href}
      className={cn(
        "flex h-11 items-center gap-3 rounded-[10px] px-3 text-[14px] font-semibold tracking-[0.01em] transition-colors",
        active ? "bg-brand text-white" : "text-white/80 hover:bg-white/[0.06] hover:text-white",
      )}
    >
      <Icon className="size-[19px]" />
      {item.label}
      {item.key === "pos" && !active && (
        <kbd className="ml-auto hidden rounded border border-white/15 px-1.5 text-[10px] font-semibold text-white/50 xl:block">
          F2
        </kbd>
      )}
    </Link>
  );
}

function UserBlock({ user }: { user: { fullName: string; role: Role } }) {
  const { pending } = useOffline();
  return (
    <div className="mt-4 flex items-center gap-3 border-t border-white/10 px-2 pt-4">
      <span className="bg-brand-soft text-brand-deep grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold">
        {initials(user.fullName)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">{user.fullName}</div>
        <div className="text-xs text-white/55">{ROLE_LABELS[user.role]}</div>
      </div>
      <form
        action={logoutAction}
        onSubmit={(e) => {
          if (
            pending.length &&
            !window.confirm(
              `${pending.length} opération(s) faite(s) hors ligne ne sont pas encore envoyées. Elles resteront sur cet appareil et partiront à votre prochaine connexion. Se déconnecter ?`,
            )
          ) {
            e.preventDefault();
            return;
          }
          // Les écrans gardés pour le mode hors ligne ne doivent pas rester après la déconnexion.
          if ("caches" in window) void caches.keys().then((keys) => keys.forEach((k) => void caches.delete(k)));
        }}
      >
        <button
          className="grid size-10 place-items-center rounded-[10px] text-white/60 hover:bg-white/[0.08] hover:text-white"
          aria-label="Se déconnecter"
          title="Se déconnecter"
        >
          <LogOut className="size-[18px]" />
        </button>
      </form>
    </div>
  );
}
