import { describe, expect, it } from "vitest";
import { DEFAULT_LOYALTY, loyaltyConfig } from "@/lib/domain/loyalty";
import {
  loyaltyEntryLabel,
  REFERRAL_CODE_RE,
  referralCountLabel,
  referralJoinPath,
  referralLoop,
  referralShareHref,
  referralShareMessage,
  shortName,
} from "@/lib/domain/referral";
import { joinLoyaltySchema, loyaltySettingsSchema } from "@/lib/validators/loyalty";

describe("referralLoop", () => {
  it("se parrainer soi-même est une boucle", () => expect(referralLoop("a", ["a"])).toBe(true));
  it("le client plus haut dans la chaîne du parrain est une boucle", () =>
    expect(referralLoop("a", ["c", "b", "a"])).toBe(true));
  it("une chaîne sans le client n'est pas une boucle", () => expect(referralLoop("a", ["c", "b"])).toBe(false));
  it("un parrain sans parrain n'est pas une boucle", () => expect(referralLoop("a", ["b"])).toBe(false));
});

describe("loyaltyEntryLabel", () => {
  it("garde les libellés des tampons", () => {
    expect(loyaltyEntryLabel({ kind: "EARN", referralSide: null, otherFirstName: null })).toBe("Tampon gagné");
    expect(loyaltyEntryLabel({ kind: "ADJUST", referralSide: null, otherFirstName: null })).toBe("Ajustement");
  });
  it("chez le parrain", () => {
    expect(loyaltyEntryLabel({ kind: "REFERRAL", referralSide: "PARRAIN", otherFirstName: "Moussa" })).toBe(
      "Parrainage de Moussa",
    );
    expect(loyaltyEntryLabel({ kind: "REFERRAL_REVERSAL", referralSide: "PARRAIN", otherFirstName: "Moussa" })).toBe(
      "Parrainage de Moussa retiré",
    );
  });
  it("chez le filleul", () => {
    expect(loyaltyEntryLabel({ kind: "REFERRAL", referralSide: "FILLEUL", otherFirstName: "Awa" })).toBe(
      "Bienvenue, parrainé par Awa",
    );
    expect(loyaltyEntryLabel({ kind: "REFERRAL_REVERSAL", referralSide: "FILLEUL", otherFirstName: "Awa" })).toBe(
      "Bienvenue retirée (parrainé par Awa)",
    );
  });
  it("l'autre personne effacée", () =>
    expect(loyaltyEntryLabel({ kind: "REFERRAL", referralSide: "PARRAIN", otherFirstName: null })).toBe(
      "Parrainage de un client",
    ));
});

describe("message WhatsApp", () => {
  const link = "https://salon.test/fidelite/rejoindre/s1?parrain=0123456789";
  it("contient le salon et le lien", () =>
    expect(referralShareMessage("Papito Cut", link)).toBe(
      `Viens te faire couper chez Papito Cut avec mon lien : tu gagnes un tampon fidélité en plus à ta première coupe, et moi aussi. ${link}`,
    ));
  it("ouvre WhatsApp sans destinataire, texte encodé", () => {
    const href = referralShareHref("Papito Cut", link);
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.slice("https://wa.me/?text=".length))).toBe(
      referralShareMessage("Papito Cut", link),
    );
  });
});

describe("referralCountLabel", () => {
  it("0, 1 et plusieurs", () => {
    expect(referralCountLabel(0)).toBe("Tes parrainages : aucun ami venu pour l'instant");
    expect(referralCountLabel(1)).toBe("Tes parrainages : 1 ami venu");
    expect(referralCountLabel(3)).toBe("Tes parrainages : 3 amis venus");
  });
});

describe("lien et nom", () => {
  it("chemin du lien de parrainage", () =>
    expect(referralJoinPath("s1", "0123456789")).toBe("/fidelite/rejoindre/s1?parrain=0123456789"));
  it("code : 10 caractères hexadécimaux", () => {
    expect(REFERRAL_CODE_RE.test("0123456789")).toBe(true);
    expect(REFERRAL_CODE_RE.test("abcdef012")).toBe(false);
    expect(REFERRAL_CODE_RE.test("ABCDEF0123")).toBe(false);
  });
  it("prénom et initiale du nom", () => {
    expect(shortName({ firstName: "Awa", lastName: "Diop" })).toBe("Awa D.");
    expect(shortName({ firstName: "Awa", lastName: "" })).toBe("Awa");
  });
});

describe("réglages", () => {
  it("le parrainage est activé par défaut", () => {
    expect(DEFAULT_LOYALTY.referralEnabled).toBe(true);
    expect(loyaltyConfig({ enabled: true }).referralEnabled).toBe(true);
    expect(loyaltyConfig({ referralEnabled: false }).referralEnabled).toBe(false);
    expect(loyaltySettingsSchema.parse({ enabled: true, stampsForReward: 10, rewardCap: 3000 }).referralEnabled).toBe(
      true,
    );
  });
  it("un code parrain illisible est ignoré à l'inscription, jamais bloquant", () => {
    const base = { salonId: "5f0c6c3e-7d1a-4a57-9a43-1b2c3d4e5f60", firstName: "Ali", phone: "70 000 00 00" };
    expect(joinLoyaltySchema.parse({ ...base, referralCode: "pas un code" }).referralCode).toBeUndefined();
    expect(joinLoyaltySchema.parse({ ...base, referralCode: " 0123456789 " }).referralCode).toBe("0123456789");
    expect(joinLoyaltySchema.parse(base).referralCode).toBeUndefined();
    expect(joinLoyaltySchema.parse({ ...base, referralCode: "ABCDEF0123" }).referralCode).toBe("abcdef0123");
  });
});
