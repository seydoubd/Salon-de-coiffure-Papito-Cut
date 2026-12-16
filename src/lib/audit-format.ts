/** Mise en forme lisible des détails d'une entrée du journal d'audit. */
import { PERIOD_LABELS } from "@/lib/domain/dates";

const KEY_LABELS: Record<string, string> = {
  reason: "motif",
  amount: "montant",
  method: "moyen",
  number: "n°",
  total: "total",
  email: "e-mail",
  role: "rôle",
  isActive: "actif",
  report: "rapport",
  format: "format",
  period: "période",
  variance: "écart",
  logo: "logo",
  category: "catégorie",
  from: "du",
  to: "au",
  description: "description",
  type: "type",
  openingFloat: "fond de caisse",
  countedAmount: "compté",
  counted: "compté",
  expected: "attendu",
  name: "nom",
  price: "prix",
  archived: "archivé",
  sessions: "séances",
  approvedBy: "validé par",
  items: "lignes",
  note: "note",
  commissions: "commissions",
  fixed: "fixe",
  advances: "avances",
  tip: "bonus",
  tipFor: "bonus pour",
  tips: "bonus des clients",
  permanent: "effacée définitivement",
  delayDays: "délai (jours)",
};

const VALUE_LABELS: Record<string, Record<string, string>> = {
  period: PERIOD_LABELS,
  type: { IN: "entrée", OUT: "sortie" },
  method: { CASH: "espèces", WAVE: "Wave", ORANGE_MONEY: "Orange Money", CARD: "carte", BANK_TRANSFER: "virement" },
};

function value(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "oui" : "non";
  if (typeof v === "number") return new Intl.NumberFormat("fr-FR").format(v);
  if (typeof v === "string") return v;
  if (typeof v === "object" && "from" in v && "to" in v) {
    const o = v as { from: unknown; to: unknown };
    return `${value(o.from)} → ${value(o.to)}`;
  }
  return JSON.stringify(v);
}

export function formatAuditDetails(metadata: Record<string, unknown> | null, max = 160): string {
  if (!metadata) return "";
  const text = Object.entries(metadata)
    // « validé par » s'affiche à côté de l'auteur, pas dans les détails.
    .filter(([k, v]) => v !== undefined && k !== "approvedBy")
    .map(
      ([k, v]) =>
        `${KEY_LABELS[k] ?? k} : ${typeof v === "string" && VALUE_LABELS[k]?.[v] ? VALUE_LABELS[k][v].toLowerCase() : value(v)}`,
    )
    .join(" · ");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const ENTITY_PATHS: Record<string, string> = {
  sale: "/ventes/",
  customer: "/clients/",
  employee: "/coiffeurs/",
  cash_register: "/caisse/journal/",
};

export function auditEntityHref(entityType: string, entityId: string | null): string | null {
  const base = ENTITY_PATHS[entityType];
  return base && entityId ? base + entityId : null;
}
