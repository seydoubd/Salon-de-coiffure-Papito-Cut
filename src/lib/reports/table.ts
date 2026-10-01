/** Modèle de tableau de rapport, indépendant du format (écran, CSV, Excel, PDF). */

export type ColumnType = "text" | "money" | "number" | "percent" | "datetime" | "date";
export type Column = { key: string; label: string; type: ColumnType; width?: number };
export type Cell = string | number | Date | null;
export type Row = Record<string, Cell>;

export type ReportTable = {
  key: string;
  title: string;
  columns: Column[];
  rows: Row[];
  /** Ligne de totaux (clés des colonnes à totaliser). */
  totals?: Row;
};

export const REPORT_KINDS = [
  "synthese",
  "ventes",
  "prestations",
  "coiffeurs",
  "paiements",
  "clients",
  "depenses",
  "forfaits",
  "produits",
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_LABELS: Record<ReportKind, string> = {
  synthese: "Synthèse",
  ventes: "Transactions",
  prestations: "Prestations",
  coiffeurs: "Coiffeurs",
  paiements: "Paiements",
  clients: "Clients",
  depenses: "Dépenses",
  forfaits: "Forfaits prépayés",
  produits: "Produits et stock",
};

export const EXPORT_FORMATS = ["csv", "xlsx", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isReportKind(v: unknown): v is ReportKind {
  return typeof v === "string" && (REPORT_KINDS as readonly string[]).includes(v);
}

export function isExportFormat(v: unknown): v is ExportFormat {
  return typeof v === "string" && (EXPORT_FORMATS as readonly string[]).includes(v);
}

/** Somme des colonnes numériques demandées. */
export function sumColumns(rows: Row[], keys: string[], labelKey: string, label = "Total"): Row {
  const out: Row = { [labelKey]: label };
  for (const k of keys) out[k] = rows.reduce((a, r) => a + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Représentation texte d'une cellule (dates dans le fuseau du salon, déjà converties en heure locale). */
export function cellText(value: Cell, type: ColumnType): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const d = `${pad(value.getUTCDate())}/${pad(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
    return type === "date" ? d : `${d} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}`;
  }
  if (type === "percent" && typeof value === "number") return `${(value / 100).toFixed(1).replace(".", ",")} %`;
  return String(value);
}

function csvEscape(s: string): string {
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV compatible Excel en français : séparateur « ; », BOM UTF-8, montants en entiers.
 * Protège contre l'injection de formules (cellules commençant par = + - @).
 */
export function toCsv(table: ReportTable): string {
  const lines = [table.columns.map((c) => csvEscape(c.label)).join(";")];
  const all = table.totals ? [...table.rows, table.totals] : table.rows;
  for (const row of all) {
    lines.push(
      table.columns
        .map((c) => {
          const v = row[c.key] ?? null;
          let s = cellText(v, c.type);
          if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return csvEscape(s);
        })
        .join(";"),
    );
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}

export function exportFileName(
  kind: ReportKind | "complet" | "comptable",
  fromYmd: string,
  toYmdInclusive: string,
  format: ExportFormat,
) {
  const span = fromYmd === toYmdInclusive ? fromYmd : `${fromYmd}_${toYmdInclusive}`;
  return kind === "comptable" ? `comptabilite-${span}.${format}` : `rapport-${kind}-${span}.${format}`;
}
