import { describe, expect, it } from "vitest";
import { applyCustomerCards, serviceLine, type CartLine } from "@/components/pos/cart-model";

const coupe = { id: "s-coupe", name: "Coupe", price: 3000 };
const barbe = { id: "s-barbe", name: "Barbe", price: 2000 };

describe("Forfait en cours du client à la caisse", () => {
  it("décompte une séance au lieu d'encaisser la prestation couverte", () => {
    const lines = [serviceLine(coupe, "e1")];
    const out = applyCustomerCards(lines, [{ id: "card1", remainingSessions: 3, serviceIds: ["s-coupe"] }]);
    expect(out[0].customerCardId).toBe("card1");
    expect(out[0].unitPrice).toBe(0);
  });

  it("laisse au prix normal une prestation non couverte ou quand il ne reste plus de séance", () => {
    const lines = [serviceLine(barbe, "e1"), serviceLine(coupe, "e1"), serviceLine(coupe, "e1")];
    const out = applyCustomerCards(lines, [{ id: "card1", remainingSessions: 1, serviceIds: ["s-coupe"] }]);
    expect(out.map((l) => l.customerCardId)).toEqual([null, "card1", null]);
    expect(out.map((l) => l.unitPrice)).toEqual([2000, 0, 3000]);
  });

  it("respecte le choix du caissier qui a retiré le forfait", () => {
    const line: CartLine = { ...serviceLine(coupe, "e1"), cardDeclined: true };
    const lines = [line];
    expect(applyCustomerCards(lines, [{ id: "card1", remainingSessions: 3, serviceIds: [] }])).toBe(lines);
  });

  it("ne change rien (même référence) quand il n'y a rien à appliquer", () => {
    const lines = [serviceLine(coupe, "e1")];
    expect(applyCustomerCards(lines, [])).toBe(lines);
  });
});
