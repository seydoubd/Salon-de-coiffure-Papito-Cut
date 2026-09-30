import "server-only";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { cellText, type ReportTable } from "@/lib/reports/table";
import type { ExportMeta } from "./xlsx";

/** Les polices standard PDF (WinAnsi) n'ont pas les espaces fines ni le signe moins typographique. */
function pdfSafe(s: string): string {
  return s.replace(/[  ]/g, " ").replace(/−/g, "-");
}

function formatAmount(v: number): string {
  const sign = v < 0 ? "-" : "";
  return sign + String(Math.abs(Math.round(v))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function display(table: ReportTable, row: ReportTable["rows"][number]): string[] {
  return table.columns.map((c) => {
    const v = row[c.key] ?? null;
    if (typeof v === "number" && (c.type === "money" || c.type === "number")) return formatAmount(v);
    return pdfSafe(cellText(v, c.type));
  });
}

/** PDF A4 (paysage si le tableau est large), en-tête salon et période, pagination. */
export function toPdf(tables: ReportTable[], meta: ExportMeta): Uint8Array<ArrayBuffer> {
  const wide = tables.some((t) => t.columns.length > 7);
  const doc = new jsPDF({ orientation: wide ? "landscape" : "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  tables.forEach((table, index) => {
    if (index > 0) doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(pdfSafe(`${meta.salonName} · ${table.title}`), 14, 16);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(107, 98, 89);
    doc.text(pdfSafe(`${meta.periodLabel} · montants en ${meta.currency} · généré le ${meta.generatedAt}`), 14, 22);
    doc.setTextColor(0, 0, 0);

    const numeric = new Set(
      table.columns.flatMap((c, i) => (c.type === "money" || c.type === "number" || c.type === "percent" ? [i] : [])),
    );
    // Largeurs proportionnelles aux largeurs Excel déclarées, sur toute la largeur utile.
    const available = pageWidth - 28;
    const declared = table.columns.reduce((a, c) => a + (c.width ?? 16), 0);
    const columnStyles = Object.fromEntries(
      table.columns.map((c, i) => [i, { cellWidth: ((c.width ?? 16) / declared) * available }]),
    );
    autoTable(doc, {
      startY: 27,
      columnStyles,
      head: [table.columns.map((c) => pdfSafe(c.label))],
      body: table.rows.map((r) => display(table, r)),
      foot: table.totals ? [display(table, table.totals)] : undefined,
      showFoot: "lastPage",
      theme: "grid",
      margin: { left: 14, right: 14, bottom: 16 },
      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 1.8,
        lineColor: [228, 223, 216],
        lineWidth: 0.1,
        overflow: "linebreak",
      },
      headStyles: { fillColor: [30, 26, 23], textColor: 255, fontStyle: "bold" },
      footStyles: { fillColor: [245, 243, 239], textColor: 20, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [252, 251, 249] },
      didParseCell: (data) => {
        if (numeric.has(data.column.index)) data.cell.styles.halign = "right";
      },
    });
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 142, 133);
    doc.text(`Page ${i} / ${pages}`, pageWidth - 14, doc.internal.pageSize.getHeight() - 8, { align: "right" });
    doc.text(pdfSafe("Comptabilité de gestion interne, non certifiée."), 14, doc.internal.pageSize.getHeight() - 8);
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
