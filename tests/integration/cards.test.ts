import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { resolvePeriod } from "@/lib/domain/dates";
import { db } from "@/server/db";
import { commissions, customerCards, customers, saleItems } from "@/server/db/schema";
import { getEmployeePerformance, getSummary } from "@/server/queries/analytics";
import { getCardsReport, getCustomerCards, getUsableCards } from "@/server/queries/cards";
import { saveCardPlan } from "@/server/services/cards";
import { openRegister } from "@/server/services/cash";
import { cancelSale, correctSale, createSale, refundSale } from "@/server/services/sales";
import { setUserPin } from "@/server/services/approval";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let planId = "";
let cardId = "";
let cardSaleId = "";
const tz = "Africa/Dakar";
const scope = () => ({ salonId: f.salon.id, tz });

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.ownerCtx, (ctx) => setUserPin(ctx, f.ownerCtx.userId, "2468"));
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
  const plan = await inTx(f.ownerCtx, (ctx) =>
    saveCardPlan(ctx, {
      name: "6 brushings",
      price: 20000,
      sessions: 6,
      validityDays: 180,
      serviceIds: [f.services.brushing.id],
      isActive: true,
    }),
  );
  planId = plan.id;
});

describe("cartes d'abonnement", () => {
  it("refuse de vendre une carte sans client", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ cardPlanId: planId, quantity: 1 }],
          payments: [{ method: "CASH", amount: 20000 }],
        }),
      ),
    ).rejects.toThrow(/client/);
  });

  it("vend une carte : CA encaissé immédiatement, carte créditée", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ cardPlanId: planId, quantity: 1 }],
        payments: [{ method: "WAVE", amount: 20000 }],
      }),
    );
    cardSaleId = res.id;
    expect(res.total).toBe(20000);
    const cards = await getUsableCards(f.salon.id, f.customer.id);
    expect(cards).toHaveLength(1);
    expect(cards[0].remainingSessions).toBe(6);
    expect(cards[0].expiresAt).not.toBeNull();
    cardId = cards[0].id;

    const summary = await getSummary(scope(), resolvePeriod("today", tz));
    expect(summary.revenue).toBe(20000);
    expect(summary.services).toBe(0); // une carte n'est pas une prestation
  });

  it("utilise une séance : ligne à 0, séance décomptée, commission sur la valeur de la séance", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [
          { serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id, customerCardId: cardId },
        ],
        payments: [],
      }),
    );
    expect(res.total).toBe(0);
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, res.id));
    expect(item.lineTotal).toBe(0);
    expect(item.commissionBase).toBe(3333); // 20 000 / 6
    expect(item.commissionAmount).toBe(667); // 20 % d'Awa
    const [com] = await db.select().from(commissions).where(eq(commissions.saleItemId, item.id));
    expect(com.amount).toBe(667);

    const [card] = await db.select().from(customerCards).where(eq(customerCards.id, cardId));
    expect(card.remainingSessions).toBe(5);

    const perf = await getEmployeePerformance(scope(), resolvePeriod("today", tz));
    const awa = perf.rows.find((r) => r.employee.firstName === "Awa")!;
    expect(awa.services).toBe(1);
    expect(awa.revenue).toBe(0);
    expect(perf.unassignedRevenue).toBe(0);
  });

  it("combine carte et prestation payante dans la même vente", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [
          { serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.fatou.id, customerCardId: cardId },
          { serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.fatou.id },
        ],
        payments: [{ method: "CASH", amount: 5000 }],
      }),
    );
    expect(res.total).toBe(5000);
    const [card] = await db.select().from(customerCards).where(eq(customerCards.id, cardId));
    expect(card.remainingSessions).toBe(4);
  });

  it("refuse un dépassement ou un autre client", async () => {
    const pay = { payments: [] as never[] };
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          customerId: f.customer.id,
          items: [{ serviceId: f.services.brushing.id, quantity: 5, customerCardId: cardId }],
          ...pay,
        }),
      ),
    ).rejects.toThrow(/que 4 séance/);
    const [other] = await db.insert(customers).values({ salonId: f.salon.id, firstName: "Khadija" }).returning();
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          customerId: other.id,
          items: [{ serviceId: f.services.brushing.id, quantity: 1, customerCardId: cardId }],
          ...pay,
        }),
      ),
    ).rejects.toThrow(/n'appartient pas/);
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        correctSale(ctx, { saleId: cardSaleId, customerId: other.id, reason: "Erreur de client" }),
      ),
    ).rejects.toThrow(/forfait prépayé/);
  });

  it("l'annulation d'une vente recrédite la séance", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [
          { serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id, customerCardId: cardId },
        ],
        payments: [],
      }),
    );
    expect((await db.select().from(customerCards).where(eq(customerCards.id, cardId)))[0].remainingSessions).toBe(3);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Client parti" }));
    expect((await db.select().from(customerCards).where(eq(customerCards.id, cardId)))[0].remainingSessions).toBe(4);
    const history = await getCustomerCards(f.salon.id, f.customer.id);
    expect(history[0].uses.filter((u) => !u.reversedAt)).toHaveLength(2);
    expect(history[0].uses.filter((u) => u.reversedAt)).toHaveLength(1);
  });

  it("décompte une séance même pour une prestation hors de la liste du forfait", async () => {
    const [before] = await db.select().from(customerCards).where(eq(customerCards.id, cardId));
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: f.services.knotless.id, quantity: 1, customerCardId: cardId }],
        payments: [],
      }),
    );
    expect(sale.total).toBe(0);
    const [after] = await db.select().from(customerCards).where(eq(customerCards.id, cardId));
    expect(after.remainingSessions).toBe(before.remainingSessions - 1);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: sale.id, reason: "Erreur de saisie" }));
    const [restored] = await db.select().from(customerCards).where(eq(customerCards.id, cardId));
    expect(restored.remainingSessions).toBe(before.remainingSessions);
  });

  it("une carte déjà utilisée ne peut pas être annulée ; une carte intégralement remboursée est désactivée", async () => {
    await expect(inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: cardSaleId, reason: "Test" }))).rejects.toThrow(
      /déjà été utilisé/,
    );
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: cardSaleId, amount: 20000, method: "WAVE", reason: "Geste commercial" }),
    );
    const [card] = await db
      .select()
      .from(customerCards)
      .where(and(eq(customerCards.id, cardId)));
    expect(card.status).toBe("CANCELLED");
    expect(await getUsableCards(f.salon.id, f.customer.id)).toHaveLength(0);
  });

  it("annuler la vente d'une carte non utilisée annule la carte", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ cardPlanId: planId, quantity: 1 }],
        discount: { type: "AMOUNT", value: 2000 },
        approvalPin: "2468",
        payments: [{ method: "CASH", amount: 18000 }],
      }),
    );
    const cards = await getUsableCards(f.salon.id, f.customer.id);
    expect(cards).toHaveLength(1);
    const [card] = await db.select().from(customerCards).where(eq(customerCards.id, cards[0].id));
    expect(card.pricePaid).toBe(18000); // réduction répercutée sur la carte
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Erreur" }));
    expect(await getUsableCards(f.salon.id, f.customer.id)).toHaveLength(0);

    const report = await getCardsReport(f.salon.id, resolvePeriod("today", tz));
    expect(report.sold.count).toBe(1); // la carte annulée ne compte pas
    expect(report.used.sessions).toBe(2);
  });
});
