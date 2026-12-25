import { describe, expect, it } from "vitest";
import { buildIncomeStatement, buildTreasury, mergeMonthly } from "@/lib/domain/accounting";

describe("comptabilité de gestion", () => {
  it("calcule le compte de résultat avec provision des commissions dues", () => {
    const s = buildIncomeStatement({
      gross: 500_000,
      discounts: 20_000,
      refunds: 10_000,
      expenses: 200_000,
      pendingCommissions: 45_000,
    });
    expect(s.netRevenue).toBe(470_000);
    expect(s.operatingResult).toBe(270_000);
    expect(s.estimatedResult).toBe(225_000);
    expect(s.marginBps).toBe(4787);
  });

  it("sépare ce que les clients n'ont pas encore payé du chiffre d'affaires encaissé", () => {
    const s = buildIncomeStatement({
      gross: 100_000,
      discounts: 0,
      refunds: 0,
      expenses: 0,
      pendingCommissions: 0,
      unpaid: 30_000,
    });
    expect(s.netRevenue).toBe(100_000);
    expect(s.unpaid).toBe(30_000);
    expect(s.collectedRevenue).toBe(70_000);
    expect(s.operatingResult).toBe(70_000);
    expect(s.estimatedResult).toBe(70_000);
    expect(s.marginBps).toBe(10_000);
  });

  it("n'affiche pas de marge sans chiffre d'affaires", () => {
    expect(
      buildIncomeStatement({ gross: 0, discounts: 0, refunds: 0, expenses: 5000, pendingCommissions: 0 }).marginBps,
    ).toBeNull();
  });

  it("regroupe la trésorerie par moyen de paiement", () => {
    const t = buildTreasury(
      [
        { method: "CASH", amount: 100_000 },
        { method: "WAVE", amount: 50_000 },
      ],
      [
        { method: "CASH", amount: 30_000 },
        { method: "BANK_TRANSFER", amount: 80_000 },
      ],
    );
    expect(t.rows.map((r) => r.method)).toEqual(["CASH", "WAVE", "BANK_TRANSFER"]);
    expect(t.rows[0].balance).toBe(70_000);
    expect(t.balance).toBe(40_000);
  });

  it("complète les mois sans activité", () => {
    const m = mergeMonthly(
      ["2026-07", "2026-08"],
      [{ bucket: "2026-08", revenue: 900 }],
      [{ bucket: "2026-07", amount: 100 }],
    );
    expect(m).toEqual([
      { month: "2026-07", revenue: 0, expenses: 100, result: -100 },
      { month: "2026-08", revenue: 900, expenses: 0, result: 900 },
    ]);
  });
});

describe("derniers mois", () => {
  it("liste 12 mois jusqu'au mois courant dans le fuseau du salon", async () => {
    const { lastMonths } = await import("@/lib/domain/dates");
    const { months, range } = lastMonths(12, "Africa/Dakar", new Date("2026-09-30T23:30:00Z"));
    expect(months[0]).toBe("2025-10");
    expect(months[11]).toBe("2026-09");
    expect(range.start.toISOString()).toBe("2025-10-01T00:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });
});
