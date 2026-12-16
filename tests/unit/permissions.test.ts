import { describe, expect, it } from "vitest";
import { can, canAccessPath } from "@/lib/domain/permissions";

describe("permissions", () => {
  it("le propriétaire a tous les droits", () => {
    expect(can("OWNER", "settings.salon")).toBe(true);
    expect(can("OWNER", "sales.cancel")).toBe(true);
  });
  it("seuls le propriétaire et le gérant ajustent les tampons", () => {
    expect(can("OWNER", "loyalty.adjust")).toBe(true);
    expect(can("MANAGER", "loyalty.adjust")).toBe(true);
    expect(can("CASHIER", "loyalty.adjust")).toBe(false);
    expect(can("STYLIST", "loyalty.adjust")).toBe(false);
  });
  it("un caissier ne modifie pas les paramètres financiers", () => {
    expect(can("CASHIER", "settings.salon")).toBe(false);
    expect(can("CASHIER", "services.manage")).toBe(false);
    expect(can("CASHIER", "employees.compensation")).toBe(false);
    expect(can("CASHIER", "sales.cancel")).toBe(false);
    expect(can("CASHIER", "sales.refund")).toBe(false);
    expect(can("CASHIER", "pos.use")).toBe(true);
    expect(can("CASHIER", "customers.manage")).toBe(true);
  });
  it("le manager gère l'opérationnel mais pas les paramètres du salon", () => {
    expect(can("MANAGER", "services.manage")).toBe(true);
    expect(can("MANAGER", "sales.refund")).toBe(true);
    expect(can("MANAGER", "settings.salon")).toBe(false);
    expect(can("MANAGER", "employees.compensation")).toBe(false);
  });
  it("accès aux routes", () => {
    expect(canAccessPath("CASHIER", "/caisse")).toBe(true);
    expect(canAccessPath("CASHIER", "/relances")).toBe(true);
    expect(canAccessPath("STYLIST", "/relances")).toBe(false);
    expect(canAccessPath("CASHIER", "/comptabilite")).toBe(false);
    expect(canAccessPath("CASHIER", "/parametres/utilisateurs")).toBe(false);
    expect(canAccessPath("STYLIST", "/caisse")).toBe(false);
    expect(canAccessPath("STYLIST", "/rendez-vous")).toBe(true);
    expect(canAccessPath("STYLIST", "/clients")).toBe(false);
    expect(canAccessPath("MANAGER", "/rapports")).toBe(true);
    expect(canAccessPath("MANAGER", "/parametres")).toBe(false);
  });
});
