import type { Role } from "./domain/constants";
import { canAny, type Permission } from "./domain/permissions";

export type NavKey =
  | "dashboard"
  | "pos"
  | "sales"
  | "appointments"
  | "queue"
  | "customers"
  | "reminders"
  | "employees"
  | "services"
  | "stock"
  | "expenses"
  | "accounting"
  | "reports"
  | "settings";

export type NavItem = { key: NavKey; href: string; label: string; permissions: Permission[] };

export const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", href: "/", label: "Tableau de bord", permissions: ["dashboard.view"] },
  { key: "pos", href: "/caisse", label: "Caisse", permissions: ["pos.use"] },
  { key: "sales", href: "/ventes", label: "Transactions", permissions: ["sales.view", "sales.viewOwn"] },
  {
    key: "appointments",
    href: "/rendez-vous",
    label: "Rendez-vous",
    permissions: ["appointments.view", "appointments.viewOwn"],
  },
  { key: "queue", href: "/file-attente", label: "File d'attente", permissions: ["queue.manage"] },
  { key: "customers", href: "/clients", label: "Clients", permissions: ["customers.view"] },
  { key: "reminders", href: "/relances", label: "À relancer", permissions: ["customers.manage"] },
  { key: "employees", href: "/coiffeurs", label: "Coiffeurs", permissions: ["employees.view"] },
  { key: "services", href: "/prestations", label: "Prestations", permissions: ["services.view"] },
  { key: "stock", href: "/stock", label: "Stock", permissions: ["stock.view"] },
  { key: "expenses", href: "/depenses", label: "Dépenses", permissions: ["expenses.view", "expenses.create"] },
  { key: "accounting", href: "/comptabilite", label: "Comptabilité", permissions: ["accounting.view"] },
  { key: "reports", href: "/rapports", label: "Rapports", permissions: ["reports.view"] },
  { key: "settings", href: "/parametres", label: "Paramètres", permissions: ["settings.salon", "settings.users"] },
];

export function navForRole(role: Role): NavItem[] {
  return NAV_ITEMS.filter((i) => canAny(role, i.permissions));
}

/** Onglets de la barre inférieure mobile (la caisse au centre). */
export const MOBILE_TABS: NavKey[] = ["dashboard", "appointments", "pos", "customers"];
