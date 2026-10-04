import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { auditLogs, saleItems, sales } from "@/server/db/schema";
import { getCurrentCash, getSummary, getTipsAndGifts } from "@/server/queries/analytics";
import { getEmployeePayroll } from "@/server/queries/payroll";
import { setUserPin } from "@/server/services/approval";
import { openRegister } from "@/server/services/cash";
import { payEmployee } from "@/server/services/payroll";
import { cancelSale, createSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const TZ = "Africa/Dakar";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const cash = async () => (await getCurrentCash({ salonId: f.salon.id, tz: TZ }))!.expected;
const dayRange = () => {
  const start = new Date(Date.now() - 24 * 3600 * 1000);
  return { start, end: new Date(Date.now() + 3600 * 1000) };
};

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 10000 }));
  await inTx(f.ownerCtx, (ctx) => setUserPin(ctx, f.ownerCtx.userId, "4321"));
});

describe("bonus des clients", () => {
  let saleId = "";

  it("le bonus est encaissé en plus du total, entre dans le tiroir mais pas dans le chiffre d'affaires", async () => {
    const before = await cash();
    const revenueBefore = (await getSummary({ salonId: f.salon.id, tz: TZ }, dayRange())).revenue;
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        tip: { amount: 1000, employeeId: f.employees.awa.id },
        payments: [{ method: "CASH", amount: 6000, amountReceived: 10000 }],
      }),
    );
    saleId = sale.id;
    expect(sale.total).toBe(5000);
    expect(await cash()).toBe(before + 6000);
    const revenue = (await getSummary({ salonId: f.salon.id, tz: TZ }, dayRange())).revenue;
    expect(revenue - revenueBefore).toBe(5000);
    const [row] = await db.select().from(sales).where(eq(sales.id, sale.id));
    expect(row).toMatchObject({ tipAmount: 1000, tipEmployeeName: "Awa" });
  });

  it("le paiement doit couvrir le total et le bonus", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
          tip: { amount: 1000, employeeId: f.employees.awa.id },
          payments: [{ method: "WAVE", amount: 5000 }],
        }),
      ),
    ).rejects.toThrow(/Paiement incomplet/);
  });

  it("le bonus va au coiffeur avec sa paie, même payé au fixe", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.mariama.id }],
        tip: { amount: 2000, employeeId: f.employees.mariama.id },
        payments: [{ method: "WAVE", amount: 7000 }],
      }),
    );
    const awa = await getEmployeePayroll(f.salon.id, TZ, f.employees.awa.id, today, today);
    expect(awa.balance.tipsAmount).toBe(1000);
    const mariama = await getEmployeePayroll(f.salon.id, TZ, f.employees.mariama.id, today, today);
    expect(mariama.balance).toMatchObject({ commissionsAmount: 0, tipsAmount: 2000 });

    const payout = await inTx(f.ownerCtx, (ctx) =>
      payEmployee(ctx, {
        employeeId: f.employees.awa.id,
        from: today,
        to: today,
        fixedAmount: 0,
        paymentMethod: "CASH",
        paidFromRegister: false,
      }),
    );
    expect(payout.tipsAmount).toBe(1000);
    expect(payout.netAmount).toBe(awa.balance.commissionsAmount + 1000);
    const after = await getEmployeePayroll(f.salon.id, TZ, f.employees.awa.id, today, today);
    expect(after.balance.tipsAmount).toBe(0);
  });

  it("une vente annulée rend aussi le bonus et le retire de la paie", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.fatou.id }],
        tip: { amount: 500, employeeId: f.employees.fatou.id },
        payments: [{ method: "CASH", amount: 5500 }],
      }),
    );
    const before = await cash();
    await inTx(f.cashierCtx, (ctx) =>
      cancelSale(ctx, { saleId: sale.id, reason: "Erreur de saisie", approvalPin: "4321" }),
    );
    expect(await cash()).toBe(before - 5500);
    const fatou = await getEmployeePayroll(f.salon.id, TZ, f.employees.fatou.id, today, today);
    expect(fatou.balance.tipsAmount).toBe(0);
    expect(saleId).not.toBe("");
  });
});

describe("prestations offertes", () => {
  it("un caissier a besoin du code du gérant pour offrir", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.awa.id, offered: true }],
          payments: [],
        }),
      ),
    ).rejects.toThrow(/Code PIN/);
  });

  it("l'offert est noté à 0 avec sa valeur, journalisé, et le coiffeur garde sa commission", async () => {
    const before = await cash();
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [
          { serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.awa.id, offered: true },
          { serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id },
        ],
        payments: [{ method: "CASH", amount: 5000 }],
        approvalPin: "4321",
      }),
    );
    expect(sale.total).toBe(5000);
    expect(await cash()).toBe(before + 5000);
    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const soin = items.find((i) => i.serviceId === f.services.soin.id)!;
    expect(soin).toMatchObject({ lineTotal: 0, offeredValue: 5000, commissionBase: 5000 });
    expect(soin.commissionAmount).toBe(1250);
    const [log] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, "sale.gift"), eq(auditLogs.entityId, sale.id)));
    expect(log.metadata).toMatchObject({ amount: 5000, items: "Soin profond", approvedBy: f.ownerCtx.userName });
  });

  it("une vente tout offerte passe sans paiement, et la journée de caisse la compte", async () => {
    const register = (await getCurrentCash({ salonId: f.salon.id, tz: TZ }))!;
    await inTx(f.ownerCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 2, employeeId: f.employees.fatou.id, offered: true }],
        payments: [],
      }),
    );
    const extras = await getTipsAndGifts({ salonId: f.salon.id }, { cashRegisterId: register.id });
    expect(extras).toMatchObject({ giftsCount: 3, giftsValue: 15000, tips: 3000, tipsCount: 2 });
  });

  it("un forfait ne peut pas être offert", async () => {
    await expect(
      inTx(f.ownerCtx, (ctx) =>
        createSale(ctx, {
          customerId: f.customer.id,
          items: [{ cardPlanId: "00000000-0000-4000-8000-000000000000", quantity: 1, offered: true }],
          payments: [],
        }),
      ),
    ).rejects.toThrow(/offert/);
  });
});
