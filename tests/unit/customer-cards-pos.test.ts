import { describe, expect, it } from "vitest";
import { backdatedAt } from "@/lib/domain/dates";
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

  it("sert d'abord la prestation habituelle du forfait, puis encaisse quand il ne reste plus de séance", () => {
    const lines = [serviceLine(barbe, "e1"), serviceLine(coupe, "e1"), serviceLine(coupe, "e1")];
    const out = applyCustomerCards(lines, [{ id: "card1", remainingSessions: 1, serviceIds: ["s-coupe"] }]);
    expect(out.map((l) => l.customerCardId)).toEqual([null, "card1", null]);
    expect(out.map((l) => l.unitPrice)).toEqual([2000, 0, 3000]);
  });

  it("décompte une séance quelle que soit la prestation", () => {
    const out = applyCustomerCards(
      [serviceLine(barbe, "e1")],
      [{ id: "card1", remainingSessions: 3, serviceIds: ["s-coupe"] }],
    );
    expect(out[0].customerCardId).toBe("card1");
    expect(out[0].unitPrice).toBe(0);
  });

  it("avec deux forfaits, prend celui dont c'est la prestation habituelle", () => {
    const out = applyCustomerCards(
      [serviceLine(barbe, "e1")],
      [
        { id: "coupes", remainingSessions: 3, serviceIds: ["s-coupe"] },
        { id: "barbes", remainingSessions: 3, serviceIds: ["s-barbe"] },
      ],
    );
    expect(out[0].customerCardId).toBe("barbes");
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

describe("Vente oubliée enregistrée à une date passée", () => {
  const tz = "Africa/Dakar";
  const now = new Date("2026-11-04T15:30:00Z");

  it("garde l'instant de saisie sans date ou avec la date du jour", () => {
    expect(backdatedAt(null, tz, now)).toEqual(now);
    expect(backdatedAt("2026-11-04", tz, now)).toEqual(now);
  });

  it("place la vente au jour choisi, à la même heure", () => {
    expect(backdatedAt("2026-11-02", tz, now).toISOString()).toBe("2026-11-02T15:30:00.000Z");
  });

  it("refuse une date future ou trop ancienne", () => {
    expect(() => backdatedAt("2026-11-05", tz, now)).toThrow(/futur/);
    expect(() => backdatedAt("2026-10-20", tz, now)).toThrow(/jours en arrière/);
  });
});
