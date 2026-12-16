import { describe, expect, it } from "vitest";
import {
  assertRedeemable,
  cardState,
  computeExpiry,
  sessionValue,
  sessionsByCard,
  type CardSnapshot,
} from "@/lib/domain/cards";

const card: CardSnapshot = {
  customerId: "c1",
  status: "ACTIVE",
  remainingSessions: 4,
  totalSessions: 6,
  pricePaid: 20000,
  serviceIds: [],
  expiresAt: null,
};

describe("cartes d'abonnement", () => {
  it("calcule la valeur d'une séance (arrondie)", () => {
    expect(sessionValue(20000, 6)).toBe(3333);
    expect(sessionValue(30000, 6)).toBe(5000);
    expect(sessionValue(1000, 0)).toBe(0);
  });

  it("calcule l'expiration", () => {
    const d = new Date("2026-01-01T10:00:00Z");
    expect(computeExpiry(d, null)).toBeNull();
    expect(computeExpiry(d, 90)?.toISOString()).toBe("2026-04-01T10:00:00.000Z");
  });

  it("détermine l'état de la carte", () => {
    const now = new Date("2026-05-01T00:00:00Z");
    expect(cardState(card, now)).toBe("ACTIVE");
    expect(cardState({ ...card, remainingSessions: 0 }, now)).toBe("USED_UP");
    expect(cardState({ ...card, expiresAt: new Date("2026-04-30T00:00:00Z") }, now)).toBe("EXPIRED");
    expect(cardState({ ...card, status: "CANCELLED" }, now)).toBe("CANCELLED");
  });

  it("accepte une séance valide", () => {
    expect(() => assertRedeemable(card, { customerId: "c1", serviceId: "s1", sessions: 2 })).not.toThrow();
  });

  it("refuse un autre client, une carte épuisée, expirée ou un dépassement", () => {
    expect(() => assertRedeemable(card, { customerId: "c2", serviceId: "s1", sessions: 1 })).toThrow(
      /n'appartient pas/,
    );
    expect(() => assertRedeemable(card, { customerId: null, serviceId: "s1", sessions: 1 })).toThrow(
      /n'appartient pas/,
    );
    expect(() =>
      assertRedeemable({ ...card, remainingSessions: 0 }, { customerId: "c1", serviceId: "s1", sessions: 1 }),
    ).toThrow(/plus de séance/);
    expect(() =>
      assertRedeemable(
        { ...card, expiresAt: new Date(Date.now() - 1000) },
        { customerId: "c1", serviceId: "s1", sessions: 1 },
      ),
    ).toThrow(/expiré/);
    expect(() => assertRedeemable(card, { customerId: "c1", serviceId: "s1", sessions: 5 })).toThrow(/que 4 séance/);
  });

  it("accepte toutes les prestations, même hors de la liste du forfait", () => {
    const limited = { ...card, serviceIds: ["s1"] };
    expect(() => assertRedeemable(limited, { customerId: "c1", serviceId: "s1", sessions: 1 })).not.toThrow();
    expect(() => assertRedeemable(limited, { customerId: "c1", serviceId: "s2", sessions: 1 })).not.toThrow();
  });

  it("totalise les séances demandées par carte", () => {
    const m = sessionsByCard([
      { customerCardId: "k1", quantity: 1 },
      { customerCardId: "k1", quantity: 2 },
      { customerCardId: null, quantity: 1 },
    ]);
    expect(m.get("k1")).toBe(3);
    expect(m.size).toBe(1);
  });
});
