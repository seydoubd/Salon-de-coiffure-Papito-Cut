import "server-only";
import { PERIOD_LABELS, shiftYmd } from "@/lib/domain/dates";
import { exportFileName, REPORT_KINDS, toCsv, type ExportFormat, type ReportKind } from "@/lib/reports/table";
import { formatDate } from "@/lib/format";
import type { AuthContext } from "@/server/auth/session";
import { periodFromParams, type SearchParams } from "@/server/period";
import { buildAccountingTables } from "@/server/queries/accounting-export";
import { buildReport } from "@/server/queries/reports";
import { toPdf } from "@/server/exports/pdf";
import { toXlsx, type ExportMeta } from "@/server/exports/xlsx";

/** `comptable` : dossier mensuel pour le comptable (Excel ou PDF). */
export type ExportRequest = { kind: ReportKind | "complet" | "comptable"; format: ExportFormat; params: SearchParams };
export type ExportFile = { body: Uint8Array<ArrayBuffer> | string; contentType: string; fileName: string };

const CONTENT_TYPES: Record<ExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

/** Construit le fichier d'export d'un rapport (ou de tous) pour la période demandée. */
export async function exportReport(auth: AuthContext, req: ExportRequest): Promise<ExportFile> {
  const tz = auth.salon.timezone;
  const p = periodFromParams(req.params, tz, "month");
  const ctx = { salonId: auth.salon.id, tz, range: p.range, fromYmd: p.fromYmd, toYmdExclusive: p.toYmdExclusive };
  const tables = [];
  if (req.kind === "comptable") {
    tables.push(...(await buildAccountingTables(ctx)));
  } else {
    const kinds = req.kind === "complet" ? [...REPORT_KINDS] : [req.kind];
    // Le CSV ne contient qu'un tableau : l'export complet en CSV se limite aux transactions.
    const effective = req.format === "csv" && req.kind === "complet" ? (["ventes"] as ReportKind[]) : kinds;
    for (const k of effective) tables.push(await buildReport(k, ctx));
  }

  const lastDay = shiftYmd(p.toYmdExclusive, -1);
  const span =
    p.fromYmd === lastDay
      ? formatDate(`${p.fromYmd}T12:00:00Z`, "d MMMM yyyy", "UTC")
      : `du ${formatDate(`${p.fromYmd}T12:00:00Z`, "d MMM yyyy", "UTC")} au ${formatDate(`${lastDay}T12:00:00Z`, "d MMM yyyy", "UTC")}`;
  const meta: ExportMeta = {
    salonName: auth.salon.name,
    periodLabel: `${req.kind === "comptable" ? "Dossier comptable · " : ""}${
      p.period === "custom" ? `Période ${span}` : `${PERIOD_LABELS[p.period]} (${span})`
    }`,
    currency: auth.salon.currency,
    generatedAt: formatDate(new Date(), "d MMM yyyy 'à' HH:mm", tz),
  };
  const fileName = exportFileName(req.kind, p.fromYmd, lastDay, req.format);
  const body =
    req.format === "csv" ? toCsv(tables[0]) : req.format === "xlsx" ? await toXlsx(tables, meta) : toPdf(tables, meta);
  return { body, contentType: CONTENT_TYPES[req.format], fileName };
}
