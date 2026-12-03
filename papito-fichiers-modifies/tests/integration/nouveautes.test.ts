import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { expenses, sales } from "@/server/db/schema";
import { getCurrentCash, getExpensesByMethod, getPaymentsByMethod } from "@/server/queries/analytics";
import { getUnpaidSummary, listSales } from "@/server/queries/records";
import { openRegister } from "@/server/services/cash";
import { createExpense } from "@/server/services/expenses";
import { cancelSale, createSale, refundSale, settleSaleDue } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";
import { autoCardAssignments, type CartLine } from "@/components/pos/use-cart";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const scope = () => ({ salonId: f.salon.id, tz: "Africa/Dakar" });
const ymd = (offsetDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar" }).format(new Date(Date.now() + offsetDays * 86400000));

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 10000 }));
});

describe("dépense oubliée (date passée)", () => {
  it("la caissière peut saisir une dépense datée d'hier, sans toucher la caisse", async () => {
    const cashBefore = (await getCurrentCash(scope()))!.expected;
    const row = await inTx(f.cashierCtx, (ctx) =>
      createExpense(ctx, {
        categoryId: f.expenseCategories.PRODUCTS.id,
        amount: 3000,
        date: ymd(-1),
        description: "Mèches oubliées",
        paymentMethod: "CASH",
        paidFromRegister: false,
      }),
    );
    expect(row.date).toBe(ymd(-1));
    expect(row.paidFromRegister).toBe(false);
    expect((await getCurrentCash(scope()))!.expected).toBe(cashBefore);
  });

  it("refuse une date dans le futur", async () => {
    await expect(
      inTx(f.ownerCtx, (ctx) =>
        createExpense(ctx, {
          categoryId: f.expenseCategories.PRODUCTS.id,
          amount: 1000,
          date: ymd(3),
          paymentMethod: "CASH",
          paidFromRegister: false,
        }),
      ),
    ).rejects.toThrow(/futur/);
  });
});

describe("payer plus tard", () => {
  let saleId = "";
  it("vente avec acompte : le reste est dû, seule l'avance entre en caisse", async () => {
    const cashBefore = (await getCurrentCash(scope()))!.expected;
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: f.services.knotless.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 10000, amountReceived: 10000 }],
        payLater: true,
      }),
    );
    saleId = res.id;
    expect(res.amountDue).toBe(20000);
    expect((await getCurrentCash(scope()))!.expected).toBe(cashBefore + 10000);
    const summary = await getUnpaidSummary(f.salon.id);
    expect(summary).toEqual({ count: 1, due: 20000 });
    const list = await listSales(f.salon.id, { unpaid: true });
    expect(list.rows.map((r) => r.id)).toEqual([saleId]);
  });

  it("refuse un « plus tard » sans cliente", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.awa.id }],
          payments: [],
          payLater: true,
        }),
      ),
    ).rejects.toThrow(/cliente/);
  });

  it("remboursement limité à la part payée", async () => {
    await expect(
      inTx(f.ownerCtx, (ctx) => refundSale(ctx, { saleId, amount: 15000, method: "CASH", reason: "test" })),
    ).rejects.toThrow(/dépasser 10000/);
  });

  it("règlement partiel puis total : la vente est soldée", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) => settleSaleDue(ctx, { saleId, method: "WAVE", amount: 25000 })),
    ).rejects.toThrow(/dépasse/);
    const a = await inTx(f.cashierCtx, (ctx) => settleSaleDue(ctx, { saleId, method: "WAVE", amount: 5000 }));
    expect(a.amountDue).toBe(15000);
    const b = await inTx(f.cashierCtx, (ctx) =>
      settleSaleDue(ctx, { saleId, method: "CASH", amount: 15000, amountReceived: 15000 }),
    );
    expect(b.amountDue).toBe(0);
    const [row] = await db.select().from(sales).where(eq(sales.id, saleId));
    expect(row.amountDue).toBe(0);
    expect(await getUnpaidSummary(f.salon.id)).toEqual({ count: 0, due: 0 });
    await expect(
      inTx(f.cashierCtx, (ctx) => settleSaleDue(ctx, { saleId, method: "CASH", amount: 1 })),
    ).rejects.toThrow(/déjà entièrement payée/);
  });

  it("annuler une vente en attente efface le reste dû", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.fatou.id }],
        payments: [],
        payLater: true,
      }),
    );
    expect(res.amountDue).toBe(5000);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "erreur" }));
    expect(await getUnpaidSummary(f.salon.id)).toEqual({ count: 0, due: 0 });
  });
});

describe("reste en caisse tous mois confondus", () => {
  it("total encaissé moins toutes les dépenses", async () => {
    const all = { start: new Date("2000-01-01T00:00:00Z"), end: new Date("2100-01-01T00:00:00Z") };
    const ins = await getPaymentsByMethod(scope(), all);
    const outs = await getExpensesByMethod(scope(), all);
    const inflow = ins.reduce((a, r) => a + r.amount, 0);
    const outflow = outs.reduce((a, r) => a + r.amount, 0);
    // 10 000 acompte + 5 000 Wave + 15 000 espèces ; dépense oubliée de 3 000.
    expect(inflow).toBe(30000);
    const exp = await db.select().from(expenses);
    expect(outflow).toBe(exp.reduce((a, e) => a + e.amount, 0));
  });
});

describe("forfait appliqué automatiquement en caisse", () => {
  const line = (key: string, serviceId: string, quantity = 1): CartLine => ({
    key,
    kind: "SERVICE",
    serviceId,
    cardPlanId: null,
    customerCardId: null,
    name: key,
    listPrice: 5000,
    unitPrice: 5000,
    quantity,
    employeeId: null,
  });
  it("applique le forfait aux prestations couvertes, dans la limite des séances", () => {
    const cards = [{ id: "c1", remainingSessions: 2, serviceIds: ["s1"] }];
    expect(autoCardAssignments([line("a", "s1"), line("b", "s2"), line("c", "s1")], cards, [])).toEqual([
      { key: "a", cardId: "c1" },
      { key: "c", cardId: "c1" },
    ]);
    expect(autoCardAssignments([line("a", "s1", 3)], cards, [])).toEqual([]);
    expect(autoCardAssignments([line("a", "s1")], cards, ["a"])).toEqual([]);
  });
});
