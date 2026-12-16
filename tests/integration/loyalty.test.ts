import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { shiftYmd, toYmd } from "@/lib/domain/dates";
import { db } from "@/server/db";
import { commissions, customers, loyaltyEntries, saleItems, salons, services } from "@/server/db/schema";
import { loyaltyBalance } from "@/server/queries/loyalty";
import { setUserPin } from "@/server/services/approval";
import { saveCardPlan } from "@/server/services/cards";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { updateSalonSettings } from "@/server/services/settings";
import { cancelSale, correctSale, createSale, refundSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let coupe: typeof services.$inferSelect; // 3 000, donne un tampon
let degrade: typeof services.$inferSelect; // 5 000, donne un tampon
const tz = "Africa/Dakar";

const balance = (customerId = f.customer.id) => loyaltyBalance(db, f.salon.id, customerId);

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

  it("une vente antérieure au lancement ne compte pas", async () => {
    const before = await balance();
    const yesterday = shiftYmd(toYmd(new Date(), tz), -1);
    await sell([{ serviceId: coupe.id, quantity: 1 }], 3000, { saleDate: yesterday });
    expect(await balance()).toBe(before);
  });
});

describe("coupe offerte", () => {
  async function setBalance(target: number) {
    const now = await balance();
    if (now !== target) {
      await inTx(f.ownerCtx, (ctx) =>
        adjustLoyalty(ctx, { customerId: f.customer.id, delta: target - now, note: "Préparation du test" }),
      );
    }
  }

  it("refuse sans coupe offerte disponible", async () => {
    await setBalance(9);
    await expect(sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0)).rejects.toThrow(/coupe offerte/);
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
