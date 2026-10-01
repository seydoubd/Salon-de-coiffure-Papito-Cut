import { describe, expect, it } from "vitest";
import { normalizeLoginId } from "@/lib/domain/login";

describe("identifiant de connexion", () => {
  it("accepte un numéro de téléphone, sous toutes ses formes", () => {
    expect(normalizeLoginId("77 123 45 67")).toBe("771234567");
    expect(normalizeLoginId("+221 77 123 45 67")).toBe("771234567");
    expect(normalizeLoginId("00221771234567")).toBe("771234567");
    expect(normalizeLoginId("77-123-45-67")).toBe("771234567");
  });
  it("accepte un nom simple, sans tenir compte des majuscules", () => {
    expect(normalizeLoginId(" Fatou ")).toBe("fatou");
    expect(normalizeLoginId("awa.diop")).toBe("awa.diop");
  });
  it("accepte un e-mail", () => {
    expect(normalizeLoginId("Patron@PapitoCut.sn")).toBe("patron@papitocut.sn");
  });
  it("refuse les identifiants vides, trop courts ou avec espaces", () => {
    expect(normalizeLoginId("")).toBeNull();
    expect(normalizeLoginId("ab")).toBeNull();
    expect(normalizeLoginId("fatou diop")).toBeNull();
    expect(normalizeLoginId("x@y")).toBeNull();
  });
});
