import { describe, expect, it } from "vitest";
import { CartError, computeCart, computeDiscount } from "@/lib/domain/cart";
import { allocateProportionally } from "@/lib/domain/money";

describe("panier", () => {
  it("additionne les prestations", () => {
    const t = computeCart([
      { unitPrice: 30000, quantity: 1 },
      { unitPrice: 5000, quantity: 1 },
    ]);
    expect(t.subtotal).toBe(35000);
    expect(t.total).toBe(35000);
    expect(t.discountAmount).toBe(0);
  });

  it("gère les quantités", () => {
    const t = computeCart([{ unitPrice: 3000, quantity: 3 }]);
    expect(t.lines[0].lineSubtotal).toBe(9000);
    expect(t.total).toBe(9000);
  });

  it("panier vide = 0", () => {
    expect(computeCart([]).total).toBe(0);
  });

  it("refuse une quantité invalide", () => {
    expect(() => computeCart([{ unitPrice: 1000, quantity: 0 }])).toThrow(CartError);
    expect(() => computeCart([{ unitPrice: 1000, quantity: 1.5 }])).toThrow(CartError);
  });

  it("applique une réduction en montant", () => {
    const t = computeCart(
      [
        { unitPrice: 30000, quantity: 1 },
        { unitPrice: 5000, quantity: 1 },
      ],
      {
        type: "AMOUNT",
        value: 3500,
      },
    );
    expect(t.discountAmount).toBe(3500);
    expect(t.total).toBe(31500);
    // répartie proportionnellement : 3000 sur 30 000, 500 sur 5 000
    expect(t.lines.map((l) => l.discountAmount)).toEqual([3000, 500]);
    expect(t.lines.map((l) => l.lineTotal)).toEqual([27000, 4500]);
  });

  it("applique une réduction en pourcentage", () => {
    const t = computeCart([{ unitPrice: 25000, quantity: 1 }], { type: "PERCENT", value: 1000 });
    expect(t.discountAmount).toBe(2500);
    expect(t.total).toBe(22500);
  });

  it("plafonne la réduction au sous-total", () => {
    expect(computeDiscount(5000, { type: "AMOUNT", value: 9000 })).toBe(5000);
    expect(computeDiscount(5000, { type: "PERCENT", value: 15000 })).toBe(5000);
  });

  it("la somme des lignes égale toujours le total (arrondis)", () => {
    const t = computeCart(
      [
        { unitPrice: 7000, quantity: 1 },
        { unitPrice: 5000, quantity: 1 },
        { unitPrice: 3000, quantity: 1 },
      ],
      { type: "AMOUNT", value: 1000 },
    );
    expect(t.lines.reduce((a, l) => a + l.lineTotal, 0)).toBe(t.total);
    expect(t.lines.reduce((a, l) => a + l.discountAmount, 0)).toBe(1000);
  });

  it("répartition proportionnelle exacte", () => {
    expect(allocateProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProportionally(0, [5, 5])).toEqual([0, 0]);
    expect(allocateProportionally(10, [0, 0])).toEqual([10, 0]);
  });
});
