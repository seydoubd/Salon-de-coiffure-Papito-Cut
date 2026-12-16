import type { Role } from "./constants";

/**
 * Permissions de l'application. Pour ajouter un rôle : l'ajouter à l'enum `user_role`
 * (migration), à `ROLES` dans constants.ts, puis lui attribuer ses permissions ci-dessous.
 */
export const PERMISSIONS = [
  "dashboard.view",
  "dashboard.financials",
  "pos.use",
  "sales.view",
  "sales.viewOwn",
  "sales.cancel",
  "sales.refund",
  "sales.correct",
  "cash.operate",
  "cash.history",
  "appointments.view",
  "appointments.viewOwn",
  "appointments.manage",
  "appointments.updateOwnStatus",
  "queue.manage",
  "customers.view",
  "customers.manage",
  "loyalty.adjust",
  "employees.view",
  "employees.manage",
  "employees.compensation",
  "commissions.pay",
  "services.view",
  "services.manage",
  "stock.view",
  "stock.manage",
  "expenses.view",
  "expenses.create",
  "expenses.delete",
  "accounting.view",
  "reports.view",
  "settings.salon",
  "settings.users",
  "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS] as Permission[];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: ALL,
  MANAGER: ALL.filter(
    (p) =>
      !["employees.compensation", "commissions.pay", "settings.salon", "settings.users", "audit.view"].includes(p) &&
      p !== "sales.viewOwn" &&
      p !== "appointments.viewOwn" &&
      p !== "appointments.updateOwnStatus",
  ),
  CASHIER: [
    "dashboard.view",
    "pos.use",
    "sales.view",
    "cash.operate",
    "appointments.view",
    "appointments.manage",
    "queue.manage",
    "customers.view",
    "customers.manage",
    "services.view",
    "expenses.create",
  ],
  STYLIST: ["dashboard.view", "sales.viewOwn", "appointments.viewOwn", "appointments.updateOwnStatus", "services.view"],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function canAny(role: Role, permissions: Permission[]): boolean {
  return permissions.some((p) => can(role, p));
}

/** Pages de l'application et permissions requises (au moins une). */
export const ROUTE_PERMISSIONS: Array<{ prefix: string; permissions: Permission[] }> = [
  { prefix: "/caisse", permissions: ["pos.use"] },
  { prefix: "/ventes", permissions: ["sales.view", "sales.viewOwn"] },
  { prefix: "/rendez-vous", permissions: ["appointments.view", "appointments.viewOwn"] },
  { prefix: "/file-attente", permissions: ["queue.manage"] },
  { prefix: "/ticket-file", permissions: ["queue.manage"] },
  { prefix: "/clients", permissions: ["customers.view"] },
  { prefix: "/relances", permissions: ["customers.manage"] },
  { prefix: "/coiffeurs", permissions: ["employees.view"] },
  { prefix: "/prestations", permissions: ["services.view"] },
  { prefix: "/stock", permissions: ["stock.view"] },
  { prefix: "/depenses", permissions: ["expenses.view", "expenses.create"] },
  { prefix: "/comptabilite", permissions: ["accounting.view"] },
  { prefix: "/rapports", permissions: ["reports.view"] },
  { prefix: "/parametres", permissions: ["settings.salon", "settings.users"] },
];

export function canAccessPath(role: Role, pathname: string): boolean {
  const rule = ROUTE_PERMISSIONS.find((r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
  if (!rule) return true;
  return canAny(role, rule.permissions);
}

/** Rôles dont le code PIN valide une annulation, un remboursement, une réduction ou un changement de prix. */
export const APPROVER_ROLES: readonly Role[] = ["OWNER", "MANAGER"];

/** Le propriétaire et le gérant valident eux-mêmes ; les autres comptes ont besoin d'un code PIN. */
export function needsApproval(role: Role): boolean {
  return !APPROVER_ROLES.includes(role);
}
