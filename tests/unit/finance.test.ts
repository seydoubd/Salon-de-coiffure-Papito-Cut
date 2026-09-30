import { describe, expect, it } from "vitest";
import { computeExpectedCash, computeVariance, isVarianceNoteRequired } from "@/lib/domain/cash";
import { computeCommission, computeEstimatedPay, resolveCommissionRate } from "@/lib/domain/commissions";
import { resolvePeriod, previousRange } from "@/lib/domain/dates";

describe("caisse physique", () => {
  it("calcule la caisse théorique et l'écart", () => {
    const expected = computeExpectedCash(50000, [
      { amount: 30000 },
      { amount: 105000 },
      { amount: -5000 },
      { amount: -5000 },
    ]);
    expect(expected).toBe(175000);
    expect(computeVariance(expected, 172000)).toBe(-3000);
    expect(computeVariance(expected, 175000)).toBe(0);
  });

  it("justification obligatoire selon le rôle", () => {
    expect(isVarianceNoteRequired(-3000, "CASHIER", ["CASHIER"])).toBe(true);
    expect(isVarianceNoteRequired(-3000, "OWNER", ["CASHIER"])).toBe(false);
    expect(isVarianceNoteRequired(0, "CASHIER", ["CASHIER"])).toBe(false);
  });
});

describe("commissions", () => {
  const commission = { compensationType: "COMMISSION" as const, commissionRate: 2000 };
  it("le taux de la prestation prime sur celui de l'employé", () => {
    expect(resolveCommissionRate(commission, 3000)).toBe(3000);
    expect(resolveCommissionRate(commission, null)).toBe(2000);
  });
  it("aucune commission pour un salaire fixe", () => {
    expect(resolveCommissionRate({ compensationType: "FIXED", commissionRate: 2000 }, 3000)).toBe(0);
    expect(resolveCommissionRate(null, 3000)).toBe(0);
  });
  it("calcule la commission sur le montant encaissé", () => {
    expect(computeCommission(30000, 3000)).toBe(9000);
    expect(computeCommission(27000, 3000)).toBe(8100);
  });
  it("rémunération estimée", () => {
    expect(computeEstimatedPay({ compensationType: "FIXED", commissionRate: 0, fixedSalary: 200000 }, 50000)).toBe(
      200000,
    );
    expect(computeEstimatedPay({ compensationType: "MIXED", commissionRate: 1000, fixedSalary: 100000 }, 25000)).toBe(
      125000,
    );
    expect(computeEstimatedPay({ compensationType: "COMMISSION", commissionRate: 3000, fixedSalary: 0 }, 42000)).toBe(
      42000,
    );
  });
});

describe("périodes (fuseau du salon)", () => {
  const now = new Date("2026-09-29T10:00:00Z");
  it("aujourd'hui et hier à Dakar", () => {
    const today = resolvePeriod("today", "Africa/Dakar", { now });
    expect(today.start.toISOString()).toBe("2026-09-29T00:00:00.000Z");
    expect(today.end.toISOString()).toBe("2026-09-30T00:00:00.000Z");
    const prev = previousRange("today", today, "Africa/Dakar");
    expect(prev.start.toISOString()).toBe("2026-09-28T00:00:00.000Z");
  });
  it("semaine commençant le lundi", () => {
    const w = resolvePeriod("week", "Africa/Dakar", { now });
    expect(w.start.toISOString()).toBe("2026-09-28T00:00:00.000Z");
  });
  it("période personnalisée inclusive", () => {
    const r = resolvePeriod("custom", "Europe/Paris", { from: "2026-09-01", to: "2026-09-30" });
    expect(r.start.toISOString()).toBe("2026-08-31T22:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-09-30T22:00:00.000Z");
  });
});
