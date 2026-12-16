import { and, eq, ne } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { resolvePeriod, shiftYmd, toYmd } from "@/lib/domain/dates";
import { db } from "@/server/db";
import { commissions, customers, loyaltyEntries, saleItems, sales, salons, services } from "@/server/db/schema";
import { getTipsAndGifts } from "@/server/queries/analytics";
import { getPublicLoyaltyCard, getReceiptLoyalty, loyaltyBalance } from "@/server/queries/loyalty";
import { setUserPin } from "@/server/services/approval";
import { saveCardPlan } from "@/server/services/cards";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, regenerateLoyaltyToken, updateLoyaltySettings } from "@/server/services/loyalty";
import { updateSalonSettings } from "@/server/services/settings";
import { createSaleOnce } from "@/server/services/offline";
import { cancelSale, correctSale, createSale, refundSale, settleSaleDue } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let coupe: typeof services.$inferSelect; // 3 000, donne un tampon
let degrade: typeof services.$inferSelect; // 5 000, donne un tampon
const tz = "Africa/Dakar";

const balance = (customerId = f.customer.id) => loyaltyBalance(db, f.salon.id, customerId);

async function setBalance(target: number) {
  const now = await balance();
  if (now !== target) {
    await inTx(f.ownerCtx, (ctx) =>
      adjustLoyalty(ctx, { customerId: f.customer.id, delta: target - now, note: "Préparation du test" }),
    );
  }
}

type Item = Parameters<typeof createSale>[1]["items"][number];
function sell(
  items: Item[],
  pay: number,
  opts: { customerId?: string | null; saleDate?: string; approvalPin?: string } = {},
) {
  return inTx(f.cashierCtx, (ctx) =>
    createSale(ctx, {
      customerId: opts.customerId === undefined ? f.customer.id : opts.customerId,
      items: items.map((i) => ({ employeeId: f.employees.awa.id, ...i })),
      payments: pay > 0 ? [{ method: "CASH", amount: pay }] : [],
      saleDate: opts.saleDate ?? null,
      approvalPin: opts.approvalPin ?? null,
    }),
  );
}

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.ownerCtx, (ctx) => setUserPin(ctx, f.ownerCtx.userId, "2468"));
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
  [coupe, degrade] = await db
    .insert(services)
    .values([
      { salonId: f.salon.id, name: "Coupe", price: 3000, durationMinutes: 30, grantsStamp: true },
      { salonId: f.salon.id, name: "Dégradé", price: 5000, durationMinutes: 30, grantsStamp: true },
    ])
    .returning();
});

describe("réglages", () => {
  it("activer fixe la date de lancement une seule fois", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
    );
    const [s1] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(s1.settings.loyalty?.enabled).toBe(true);
    const launchedAt = s1.settings.loyalty?.launchedAt;
    expect(launchedAt).toBeTruthy();

    await inTx(f.ownerCtx, (ctx) =>
      updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
    );
    const [s2] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(s2.settings.loyalty?.launchedAt).toBe(launchedAt);
  });

  it("refuse un plafond de coupe offerte à 0", async () => {
    await expect(
      inTx(f.ownerCtx, (ctx) => updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 0 })),
    ).rejects.toThrow(/au moins 1 FCFA/);
  });

  it("enregistrer les paramètres du salon ne perd pas la fidélité", async () => {
    const [before] = await db.select().from(salons).where(eq(salons.id, f.salon.id));
    await inTx(f.ownerCtx, (ctx) =>
      updateSalonSettings(ctx, {
        name: before.name,
        address: before.address,
        phone: before.phone,
        email: before.email,
        currency: before.currency,
        timezone: before.timezone,
        receiptFooter: "Merci !",
        receiptWidth: 80,
        homeTravelFee: 0,
        varianceNoteRequiredFor: ["CASHIER"],
        openingHours: before.openingHours!,
      }),
    );
    const [after] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(after.settings.receiptFooter).toBe("Merci !");
    expect(after.settings.loyalty?.enabled).toBe(true);
  });
});

describe("tampons gagnés", () => {
  it("une coupe payée donne un tampon", async () => {
    const before = await balance();
    await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await balance()).toBe(before + 1);
  });

  it("un seul tampon par vente, même avec deux coupes", async () => {
    const before = await balance();
    await sell(
      [
        { serviceId: coupe.id, quantity: 2 },
        { serviceId: degrade.id, quantity: 1 },
      ],
      11000,
    );
    expect(await balance()).toBe(before + 1);
  });

  it("une prestation sans tampon ne donne rien", async () => {
    const before = await balance();
    await sell([{ serviceId: f.services.brushing.id, quantity: 1 }], 5000);
    expect(await balance()).toBe(before);
  });

  it("une vente sans client ne donne rien", async () => {
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000, { customerId: null });
    const entries = await db.select().from(loyaltyEntries).where(eq(loyaltyEntries.saleId, res.id));
    expect(entries).toHaveLength(0);
  });

  it("le geste offert ne donne pas de tampon", async () => {
    const before = await balance();
    await sell([{ serviceId: coupe.id, quantity: 1, offered: true }], 0, { approvalPin: "2468" });
    expect(await balance()).toBe(before);
  });

  it("la séance de forfait ne donne pas de tampon", async () => {
    const plan = await inTx(f.ownerCtx, (ctx) =>
      saveCardPlan(ctx, {
        name: "3 coupes",
        price: 8000,
        sessions: 3,
        validityDays: null,
        serviceIds: [coupe.id],
        isActive: true,
      }),
    );
    const before = await balance();
    await sell([{ cardPlanId: plan.id, quantity: 1, employeeId: null }], 8000);
    const [card] = await db.query.customerCards.findMany({ where: (c, { eq: e }) => e(c.planId, plan.id) });
    await sell([{ serviceId: coupe.id, quantity: 1, customerCardId: card.id }], 0);
    expect(await balance()).toBe(before);
  });

  it("payer plus tard : le tampon attend que la vente soit soldée", async () => {
    const before = await balance();
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: coupe.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 1000 }],
        payLater: true,
      }),
    );
    expect(res.amountDue).toBe(2000);
    expect(await balance()).toBe(before);
    await inTx(f.cashierCtx, (ctx) => settleSaleDue(ctx, { saleId: res.id, method: "CASH", amount: 1500 }));
    expect(await balance()).toBe(before);
    await inTx(f.cashierCtx, (ctx) => settleSaleDue(ctx, { saleId: res.id, method: "WAVE", amount: 500 }));
    expect(await balance()).toBe(before + 1);
  });

  it("payer plus tard puis annulée : jamais de tampon", async () => {
    const before = await balance();
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: coupe.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [],
        payLater: true,
      }),
    );
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Client parti" }));
    expect(await balance()).toBe(before);
  });

  it("une vente antérieure au lancement ne compte pas", async () => {
    const before = await balance();
    const yesterday = shiftYmd(toYmd(new Date(), tz), -1);
    await sell([{ serviceId: coupe.id, quantity: 1 }], 3000, { saleDate: yesterday });
    expect(await balance()).toBe(before);
  });
});

describe("coupe offerte", () => {
  it("refuse sans coupe offerte disponible", async () => {
    await setBalance(9);
    await expect(sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0)).rejects.toThrow(
      /pas encore de coupe offerte/,
    );
    expect(await balance()).toBe(9);
  });

  it("coupe à 5 000 : le client paie 2 000, commission sur 5 000, pas de tampon", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    expect(res.total).toBe(2000);
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, res.id));
    expect(item.loyaltyDiscount).toBe(3000);
    expect(item.lineTotal).toBe(2000);
    expect(item.commissionBase).toBe(5000);
    expect(item.commissionAmount).toBe(1000); // 20 % d'Awa
    const [com] = await db.select().from(commissions).where(eq(commissions.saleItemId, item.id));
    expect(com.amount).toBe(1000);
    expect(await balance()).toBe(0); // −10, et la visite récompense ne donne rien
  });

  it("coupe à 3 000 : entièrement offerte, sans paiement", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0);
    expect(res.total).toBe(0);
    expect(await balance()).toBe(0);
  });

  it("refuse sur une prestation sans tampon", async () => {
    await setBalance(10);
    await expect(sell([{ serviceId: f.services.brushing.id, quantity: 1, loyaltyReward: true }], 2000)).rejects.toThrow(
      /coupe offerte/,
    );
  });

  it("une seule coupe offerte par vente", async () => {
    await setBalance(20);
    await expect(
      sell(
        [
          { serviceId: coupe.id, quantity: 1, loyaltyReward: true },
          { serviceId: degrade.id, quantity: 1, loyaltyReward: true },
        ],
        2000,
      ),
    ).rejects.toThrow(/Une seule coupe offerte/);
  });
});

describe("corrections de ventes", () => {
  it("annuler retire le tampon", async () => {
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Erreur de saisie" }));
    expect(await balance()).toBe(before);
  });

  it("une vente annulée n'apparaît plus dans les dernières visites de la carte publique", async () => {
    const [c] = await db
      .select({ token: customers.loyaltyToken })
      .from(customers)
      .where(eq(customers.id, f.customer.id));
    const count = async () => (await getPublicLoyaltyCard(c.token))!.visits.length;
    const before = await count();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await count()).toBe(Math.min(before + 1, 5));
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Erreur de saisie" }));
    expect(await count()).toBe(before);
  });

  it("le reçu ignore un client supprimé", async () => {
    expect(await getReceiptLoyalty(f.salon.id, f.customer.id)).not.toBeNull();
    await db.update(customers).set({ deletedAt: new Date() }).where(eq(customers.id, f.customer.id));
    expect(await getReceiptLoyalty(f.salon.id, f.customer.id)).toBeNull();
    await db.update(customers).set({ deletedAt: null }).where(eq(customers.id, f.customer.id));
  });

  it("annuler la vente de la coupe offerte rend la récompense", async () => {
    const now = await balance();
    await inTx(f.ownerCtx, (ctx) =>
      adjustLoyalty(ctx, { customerId: f.customer.id, delta: 10 - now, note: "Préparation du test" }),
    );
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    expect(await balance()).toBe(0);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Client parti" }));
    expect(await balance()).toBe(10);
    // Une seconde contrepassation est impossible : la vente est déjà annulée.
    await expect(inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Encore" }))).rejects.toThrow();
    expect(await balance()).toBe(10);
  });

  it("remboursement partiel : le tampon reste ; total : il part", async () => {
    const before = await balance();
    const res = await sell(
      [
        { serviceId: coupe.id, quantity: 1 },
        { serviceId: f.services.brushing.id, quantity: 1 },
      ],
      8000,
    );
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => refundSale(ctx, { saleId: res.id, amount: 5000, method: "CASH", reason: "Geste" }));
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => refundSale(ctx, { saleId: res.id, amount: 3000, method: "CASH", reason: "Solde" }));
    expect(await balance()).toBe(before);
  });

  it("changer le client d'une vente déplace le tampon", async () => {
    const [other] = await db
      .insert(customers)
      .values({ salonId: f.salon.id, firstName: "Mehdi", phone: "70 000 00 01" })
      .returning();
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    await inTx(f.ownerCtx, (ctx) =>
      correctSale(ctx, { saleId: res.id, customerId: other.id, reason: "Mauvais client" }),
    );
    expect(await balance()).toBe(before);
    expect(await balance(other.id)).toBe(1);
  });

  it("le client d'une vente avec coupe offerte ne peut pas être changé", async () => {
    const now = await balance();
    // Le solde vaut déjà 10 après les cas précédents : un ajustement de 0 serait refusé.
    if (now !== 10) {
      await inTx(f.ownerCtx, (ctx) =>
        adjustLoyalty(ctx, { customerId: f.customer.id, delta: 10 - now, note: "Préparation du test" }),
      );
    }
    const res = await sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0);
    const [other] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.salonId, f.salon.id), eq(customers.firstName, "Mehdi")));
    await expect(
      inTx(f.ownerCtx, (ctx) => correctSale(ctx, { saleId: res.id, customerId: other.id, reason: "Test" })),
    ).rejects.toThrow(/coupe offerte/);
  });
});

describe("revue du carnet", () => {
  const enable = (enabled: boolean) =>
    inTx(f.ownerCtx, (ctx) => updateLoyaltySettings(ctx, { enabled, stampsForReward: 10, rewardCap: 3000 }));

  it("changer le coiffeur d'une coupe offerte remboursée ne rend pas la commission reprise", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: res.id, amount: 2000, method: "CASH", reason: "Rembourse" }),
    );
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, res.id));
    await inTx(f.ownerCtx, (ctx) =>
      correctSale(ctx, {
        saleId: res.id,
        items: [{ saleItemId: item.id, employeeId: f.employees.fatou.id }],
        reason: "Mauvais coiffeur",
      }),
    );
    const live = await db
      .select()
      .from(commissions)
      .where(and(eq(commissions.saleItemId, item.id), ne(commissions.status, "CANCELLED")));
    // 5 000 de valeur habituelle moins les 2 000 remboursés : base 3 000 au taux de Fatou (10 %).
    expect(live).toHaveLength(1);
    expect(live[0].employeeId).toBe(f.employees.fatou.id);
    expect(live[0].baseAmount).toBe(3000);
    expect(live[0].amount).toBe(300);
  });

  it("rembourser la vente de la coupe offerte ne rend pas la récompense", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    expect(await balance()).toBe(0);
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: res.id, amount: 2000, method: "CASH", reason: "Rembourse" }),
    );
    expect(await balance()).toBe(0);
  });

  it("refuse une coupe offerte dont la remise serait nulle", async () => {
    const [gratuite] = await db
      .insert(services)
      .values({ salonId: f.salon.id, name: "Retouche", price: 0, durationMinutes: 10, grantsStamp: true })
      .returning();
    await setBalance(10);
    await expect(sell([{ serviceId: gratuite.id, quantity: 1, loyaltyReward: true }], 0)).rejects.toThrow(
      /ne peut pas être offerte avec la fidélité/,
    );
    expect(await balance()).toBe(10);
  });

  it("refuse une coupe offerte avec un prix modifié", async () => {
    await setBalance(10);
    await expect(sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true, unitPrice: 1000 }], 0)).rejects.toThrow(
      /coupe offerte/,
    );
    expect(await balance()).toBe(10);
  });

  it("une réduction sur la vente garde la commission de la coupe offerte au prix normal", async () => {
    await setBalance(10);
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: degrade.id, quantity: 1, employeeId: f.employees.awa.id, loyaltyReward: true }],
        discount: { type: "AMOUNT", value: 500 },
        payments: [{ method: "CASH", amount: 1500 }],
        approvalPin: "2468",
      }),
    );
    expect(res.total).toBe(1500);
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, res.id));
    expect(item.loyaltyDiscount).toBe(3000);
    expect(item.commissionBase).toBe(5000);
    expect(item.commissionAmount).toBe(1000);
  });

  it("retirer le client d'une vente retire le tampon", async () => {
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => correctSale(ctx, { saleId: res.id, customerId: null, reason: "Client inconnu" }));
    expect(await balance()).toBe(before);
  });

  it("aucun tampon tant que le programme est désactivé", async () => {
    await enable(false);
    try {
      const before = await balance();
      await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
      expect(await balance()).toBe(before);
    } finally {
      await enable(true);
    }
  });

  it("programme désactivé : corriger le client déplace quand même le tampon déjà donné", async () => {
    const [other] = await db
      .insert(customers)
      .values({ salonId: f.salon.id, firstName: "Ibrahima", phone: "70 000 00 02" })
      .returning();
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await balance()).toBe(before + 1);
    await enable(false);
    try {
      await inTx(f.ownerCtx, (ctx) =>
        correctSale(ctx, { saleId: res.id, customerId: other.id, reason: "Mauvais client" }),
      );
      expect(await balance()).toBe(before);
      expect(await balance(other.id)).toBe(1);
    } finally {
      await enable(true);
    }
    const [s] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(s.settings.loyalty?.enabled).toBe(true);
  });

  it("une vente hors ligne rejouée n'utilise qu'une seule coupe offerte", async () => {
    await setBalance(20);
    const opId = crypto.randomUUID();
    const input = {
      customerId: f.customer.id,
      items: [{ serviceId: coupe.id, quantity: 1, employeeId: f.employees.awa.id, loyaltyReward: true }],
      payments: [],
    };
    const first = await inTx(f.cashierCtx, (ctx) => createSaleOnce(ctx, opId, input));
    const again = await inTx(f.cashierCtx, (ctx) => createSaleOnce(ctx, opId, input));
    expect(again.duplicate).toBe(true);
    expect(again.id).toBe(first.id);
    const redeems = await db
      .select()
      .from(loyaltyEntries)
      .where(and(eq(loyaltyEntries.saleId, first.id), eq(loyaltyEntries.kind, "REDEEM")));
    expect(redeems).toHaveLength(1);
    expect(await balance()).toBe(10);
  });
});

describe("lien personnel", () => {
  it("chaque client a un jeton ; le régénérer invalide l'ancien", async () => {
    const [before] = await db.select().from(customers).where(eq(customers.id, f.customer.id));
    expect(before.loyaltyToken).toMatch(/^[0-9a-f]{32}$/);
    const token = await inTx(f.ownerCtx, (ctx) => regenerateLoyaltyToken(ctx, f.customer.id));
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(token).not.toBe(before.loyaltyToken);
  });
});

describe("coût de la fidélité", () => {
  const cost = () => getTipsAndGifts({ salonId: f.salon.id, tz }, { range: resolvePeriod("today", tz) });

  /** Valeurs recalculées sans passer par la requête testée : lignes de coupes offertes des ventes non annulées. */
  async function expected() {
    const items = await db
      .select({ id: saleItems.id, discount: saleItems.loyaltyDiscount, status: sales.status })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(eq(saleItems.salonId, f.salon.id));
    const live = items.filter((i) => i.discount > 0 && i.status !== "CANCELLED");
    const ids = new Set(live.map((i) => i.id));
    const coms = (await db.select().from(commissions).where(eq(commissions.salonId, f.salon.id))).filter(
      (c) => ids.has(c.saleItemId) && c.status !== "CANCELLED",
    );
    return {
      count: live.length,
      value: live.reduce((a, i) => a + i.discount, 0),
      commissions: coms.reduce((a, c) => a + c.amount, 0),
    };
  }

  it("correspond aux lignes et commissions réelles", async () => {
    const r = await cost();
    const e = await expected();
    expect(r.loyaltyCount).toBeGreaterThan(0);
    expect({ count: r.loyaltyCount, value: r.loyaltyValue, commissions: r.loyaltyCommissions }).toEqual(e);
  });

  it("une coupe offerte ajoute 3 000 de remise et 1 000 de commission ; annulée, elle disparaît", async () => {
    const before = await cost();
    await setBalance(10);
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    const during = await cost();
    expect(during.loyaltyCount).toBe(before.loyaltyCount + 1);
    expect(during.loyaltyValue).toBe(before.loyaltyValue + 3000);
    expect(during.loyaltyCommissions).toBe(before.loyaltyCommissions + 1000);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Client parti" }));
    const after = await cost();
    expect(after.loyaltyCount).toBe(before.loyaltyCount);
    expect(after.loyaltyValue).toBe(before.loyaltyValue);
    expect(after.loyaltyCommissions).toBe(before.loyaltyCommissions);
  });

  it("un remboursement total reprend la commission (lignes négatives comprises)", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: res.id, amount: 2000, method: "CASH", reason: "Rembourse" }),
    );
    const r = await cost();
    const e = await expected();
    expect(r.loyaltyCommissions).toBe(e.commissions);
    expect(r.loyaltyValue).toBe(e.value);
  });
});
