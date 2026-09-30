import "server-only";
import ExcelJS from "exceljs";
import type { ReportTable } from "@/lib/reports/table";

export type ExportMeta = { salonName: string; periodLabel: string; currency: string; generatedAt: string };

const NUMBER_FORMAT = "#,##0";

function addSheet(wb: ExcelJS.Workbook, table: ReportTable, meta: ExportMeta) {
  // Excel limite les noms d'onglet à 31 caractères, sans / \ ? * [ ].
  const ws = wb.addWorksheet(table.title.replace(/[/\\?*[\]]/g, "-").slice(0, 31), {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  ws.addRow([`${meta.salonName} · ${table.title}`]).font = { bold: true, size: 14 };
  ws.addRow([`${meta.periodLabel} · montants en ${meta.currency} · généré le ${meta.generatedAt}`]).font = {
    italic: true,
    color: { argb: "FF6B6259" },
  };
  ws.addRow([]);
  const header = ws.addRow(table.columns.map((c) => c.label));
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E1A17" } };
    cell.alignment = { vertical: "middle" };
  });

  const write = (row: ReportTable["rows"][number], bold = false) => {
    const r = ws.addRow(
      table.columns.map((c) => {
        const v = row[c.key];
        if (v === undefined || v === null) return null;
        if (c.type === "percent" && typeof v === "number") return v / 10_000;
        return v;
      }),
    );
    if (bold) {
      r.font = { bold: true };
      r.eachCell((cell) => {
        cell.border = { top: { style: "thin" } };
      });
    }
  };
  table.rows.forEach((row) => write(row));
  if (table.totals) write(table.totals, true);

  table.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width ?? 16;
    if (c.type === "money" || c.type === "number") col.numFmt = NUMBER_FORMAT;
    if (c.type === "percent") col.numFmt = "0.0%";
    if (c.type === "datetime") col.numFmt = "dd/mm/yyyy hh:mm";
    if (c.type === "date") col.numFmt = "dd/mm/yyyy";
  });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: table.columns.length } };
}

/** Classeur Excel : un onglet par rapport. */
export async function toXlsx(tables: ReportTable[], meta: ExportMeta): Promise<Uint8Array<ArrayBuffer>> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.salonName;
  wb.created = new Date();
  for (const t of tables) addSheet(wb, t, meta);
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
