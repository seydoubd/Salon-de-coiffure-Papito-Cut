import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOYALTY,
  loyaltyConfig,
  loyaltyProgress,
  phoneKey,
  rewardDiscount,
  saleEarnsStamp,
  type StampLine,
} from "@/lib/domain/loyalty";

const coupe: StampLine = { grantsStamp: true, byCard: false, offered: false, reward: false, netPaid: 3000 };
const soin: StampLine = { grantsStamp: false, byCard: false, offered: false, reward: false, netPaid: 3000 };
const launchedAt = "2026-12-01T00:00:00.000Z";
const at = new Date("2026-12-10T10:00:00.000Z");
const sale = (lines: StampLine[], o: Partial<Parameters<typeof saleEarnsStamp>[0]> = {}) =>
  saleEarnsStamp({ hasCustomer: true, cancelled: false, at, launchedAt, lines, ...o });

describe("loyaltyConfig", () => {
  it("complète les réglages absents avec les valeurs par défaut", () => {
    expect(loyaltyConfig(undefined)).toEqual(DEFAULT_LOYALTY);
    expect(loyaltyConfig({ enabled: true })).toEqual({ ...DEFAULT_LOYALTY, enabled: true });
  });
  it("une valeur explicitement undefined ou null ne remplace pas le défaut", () => {
    expect(loyaltyConfig({ stampsForReward: undefined, rewardCap: null as unknown as number })).toEqual(
      DEFAULT_LOYALTY,
    );
  });
});

describe("saleEarnsStamp", () => {
  it("une coupe payée donne un tampon", () => expect(sale([coupe])).toBe(true));
  it("une prestation sans tampon ne donne rien", () => expect(sale([soin])).toBe(false));
  it("coupe + soin : un tampon (la règle ne compte pas les lignes)", () => expect(sale([coupe, soin])).toBe(true));
  it("date de lancement illisible : pas de tampon", () =>
    expect(sale([coupe], { launchedAt: "n'importe quoi" })).toBe(false));
  it("pas de client : pas de tampon", () => expect(sale([coupe], { hasCustomer: false })).toBe(false));
  it("vente annulée : pas de tampon", () => expect(sale([coupe], { cancelled: true })).toBe(false));
  it("vente à crédit pas encore soldée : pas de tampon", () => expect(sale([coupe], { unpaid: true })).toBe(false));
  it("programme jamais lancé : pas de tampon", () => expect(sale([coupe], { launchedAt: null })).toBe(false));
  it("vente antérieure au lancement : pas de tampon", () =>
    expect(sale([coupe], { at: new Date("2026-11-30T23:00:00.000Z") })).toBe(false));
  it("séance de forfait : pas de tampon", () => expect(sale([{ ...coupe, byCard: true, netPaid: 0 }])).toBe(false));
  it("geste offert : pas de tampon", () => expect(sale([{ ...coupe, offered: true, netPaid: 0 }])).toBe(false));
  it("visite de récompense : pas de tampon, même avec une autre coupe payée", () =>
    expect(sale([{ ...coupe, reward: true, netPaid: 2000 }, coupe])).toBe(false));
  it("coupe entièrement remboursée : plus de tampon", () => expect(sale([{ ...coupe, netPaid: 0 }])).toBe(false));
  it("coupe partiellement remboursée : le tampon reste", () => expect(sale([{ ...coupe, netPaid: 1 }])).toBe(true));
});

describe("rewardDiscount", () => {
  it("plafonne la remise", () => {
    expect(rewardDiscount(5000, 3000)).toBe(3000);
    expect(rewardDiscount(3000, 3000)).toBe(3000);
    expect(rewardDiscount(2000, 3000)).toBe(2000);
  });
});

describe("loyaltyProgress", () => {
  it("compte les tampons et les coupes offertes", () => {
    expect(loyaltyProgress(0, 10)).toEqual({ balance: 0, rewards: 0, stamps: 0, toNext: 10 });
    expect(loyaltyProgress(7, 10)).toEqual({ balance: 7, rewards: 0, stamps: 7, toNext: 3 });
    expect(loyaltyProgress(10, 10)).toEqual({ balance: 10, rewards: 1, stamps: 0, toNext: 10 });
    expect(loyaltyProgress(23, 10)).toEqual({ balance: 23, rewards: 2, stamps: 3, toNext: 7 });
  });
  it("solde négatif : aucune case remplie, le retard s'ajoute", () => {
    expect(loyaltyProgress(-1, 10)).toEqual({ balance: -1, rewards: 0, stamps: 0, toNext: 11 });
  });
});

describe("phoneKey", () => {
  it("ramène les saisies sénégalaises à 9 chiffres", () => {
    expect(phoneKey("77 123 45 67")).toBe("771234567");
    expect(phoneKey("+221 77 123 45 67")).toBe("771234567");
    expect(phoneKey("00221771234567")).toBe("771234567");
    expect(phoneKey("221771234567")).toBe("771234567");
  });
  it("refuse une saisie trop courte ou vide", () => {
    expect(phoneKey("12")).toBeNull();
    expect(phoneKey("")).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});
