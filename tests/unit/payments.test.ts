import { describe, expect, it } from "vitest";
import { cashPortion, computeChange, PaymentError, settlePayments } from "@/lib/domain/payments";

describe("paiements", () => {
  it("espèces avec monnaie à rendre", () => {
    const [p] = settlePayments(30000, [{ method: "CASH", amount: 30000, amountReceived: 35000 }]);
    expect(p.changeGiven).toBe(5000);
    expect(p.amountReceived).toBe(35000);
    expect(computeChange(30000, 35000)).toBe(5000);
  });

  it("espèces : montant reçu insuffisant", () => {
    expect(() => settlePayments(30000, [{ method: "CASH", amount: 30000, amountReceived: 20000 }])).toThrow(
      PaymentError,
    );
  });

  it.each(["WAVE", "ORANGE_MONEY", "CARD"] as const)("paiement %s avec référence", (method) => {
    const [p] = settlePayments(30000, [{ method, amount: 30000, reference: "  TX-123 " }]);
    expect(p.method).toBe(method);
    expect(p.reference).toBe("TX-123");
    expect(p.changeGiven).toBe(0);
  });

  it("paiement mixte valide si la somme égale le total", () => {
    const res = settlePayments(30000, [
      { method: "CASH", amount: 15000 },
      { method: "WAVE", amount: 15000 },
    ]);
    expect(res).toHaveLength(2);
    expect(cashPortion(res)).toBe(15000);
  });

  it("paiement mixte refusé s'il reste un montant", () => {
    expect(() =>
      settlePayments(30000, [
        { method: "CASH", amount: 10000 },
        { method: "WAVE", amount: 15000 },
      ]),
    ).toThrow(/il reste 5000/);
  });

  it("paiement refusé s'il dépasse le total", () => {
    expect(() => settlePayments(30000, [{ method: "WAVE", amount: 35000 }])).toThrow(PaymentError);
  });

  it("aucun paiement refusé", () => {
    expect(() => settlePayments(1000, [])).toThrow(PaymentError);
  });
});
