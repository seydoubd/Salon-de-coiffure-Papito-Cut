import { describe, expect, it } from "vitest";
import { cellText, exportFileName, sumColumns, toCsv, type ReportTable } from "@/lib/reports/table";

const table: ReportTable = {
  key: "ventes",
  title: "Transactions",
  columns: [
    { key: "date", label: "Date", type: "datetime" },
    { key: "customer", label: "Cliente", type: "text" },
    { key: "net", label: "CA net", type: "money" },
  ],
  rows: [
    { date: new Date(Date.UTC(2026, 8, 3, 9, 5)), customer: "Awa; « la reine »", net: 25000 },
    { date: new Date(Date.UTC(2026, 8, 4, 14, 0)), customer: '=HYPERLINK("x")', net: 5000 },
  ],
};

describe("exports", () => {
  it("produit un CSV pour Excel français (BOM, point-virgule, échappement)", () => {
    const csv = toCsv({ ...table, totals: sumColumns(table.rows, ["net"], "customer") });
    expect(csv.startsWith("﻿Date;Cliente;CA net\r\n")).toBe(true);
    expect(csv).toContain('03/09/2026 09:05;"Awa; « la reine »";25000');
    expect(csv).toContain(";Total;30000");
  });

  it("neutralise les formules dans les cellules texte", () => {
    expect(toCsv(table)).toContain(`;"'=HYPERLINK(""x"")";5000`);
  });

  it("formate dates et pourcentages", () => {
    expect(cellText(new Date(Date.UTC(2026, 0, 2)), "date")).toBe("02/01/2026");
    expect(cellText(4787, "percent")).toBe("47,9 %");
    expect(cellText(null, "text")).toBe("");
  });

  it("nomme les fichiers avec la période", () => {
    expect(exportFileName("ventes", "2026-09-01", "2026-09-30", "xlsx")).toBe(
      "rapport-ventes-2026-09-01_2026-09-30.xlsx",
    );
    expect(exportFileName("complet", "2026-09-30", "2026-09-30", "pdf")).toBe("rapport-complet-2026-09-30.pdf");
  });
});
