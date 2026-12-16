import { describe, expect, it } from "vitest";
import { applyLoyaltyReward, applyNewPlan, serviceLine, type CartLine } from "@/components/pos/cart-model";

const coupe = serviceLine({ id: "s1", name: "Dégradé", price: 5000, grantsStamp: true }, "e1", "a");
const soin = serviceLine({ id: "s2", name: "Soin", price: 3000, grantsStamp: false }, "e1", "b");

describe("applyLoyaltyReward", () => {
  it("applique la remise plafonnée sur une prestation à tampon", () => {
    const [l] = applyLoyaltyReward([coupe], "a", true, 3000);
    expect(l.loyaltyReward).toBe(true);
    expect(l.unitPrice).toBe(2000);
  });
  it("ignore une prestation sans tampon", () => {
    const [l] = applyLoyaltyReward([soin], "b", true, 3000);
    expect(l.loyaltyReward).toBeFalsy();
    expect(l.unitPrice).toBe(3000);
  });
  it("une seule ligne à la fois", () => {
    const other = { ...coupe, key: "c" };
    const lines = applyLoyaltyReward(applyLoyaltyReward([coupe, other], "a", true, 3000), "c", true, 3000);
    expect(lines.filter((l) => l.loyaltyReward).map((l) => l.key)).toEqual(["c"]);
    expect(lines.find((l) => l.key === "a")!.unitPrice).toBe(5000);
  });
  it("retirer remet le prix normal", () => {
    const [l] = applyLoyaltyReward(applyLoyaltyReward([coupe], "a", true, 3000), "a", false, 3000);
    expect(l.loyaltyReward).toBe(false);
    expect(l.unitPrice).toBe(5000);
  });
});

describe("applyNewPlan et coupe offerte", () => {
  const plan: CartLine = {
    key: "p",
    kind: "CARD",
    serviceId: null,
    cardPlanId: "plan1",
    customerCardId: null,
    planServiceIds: [],
    planSessions: 5,
    name: "Forfait",
    listPrice: 20000,
    unitPrice: 20000,
    quantity: 1,
    employeeId: null,
  };
  it("ne remplace pas une ligne en coupe offerte", () => {
    const lines = applyNewPlan([...applyLoyaltyReward([coupe], "a", true, 3000), plan], "plan1");
    const l = lines.find((x) => x.key === "a")!;
    expect(l.loyaltyReward).toBe(true);
    expect(l.newCardPlanId).toBeFalsy();
    expect(l.unitPrice).toBe(2000);
  });
  it("choisit une autre ligne couverte non offerte", () => {
    const other = { ...coupe, key: "c" };
    const lines = applyNewPlan([...applyLoyaltyReward([coupe, other], "a", true, 3000), plan], "plan1");
    expect(lines.find((x) => x.key === "a")!.newCardPlanId).toBeFalsy();
    expect(lines.find((x) => x.key === "c")!.newCardPlanId).toBe("plan1");
  });
});
