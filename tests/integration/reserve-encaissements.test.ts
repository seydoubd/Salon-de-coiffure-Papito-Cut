import { beforeAll, describe, expect, it } from "vitest";
import { getCurrentCash, getRegisterPayments, getSummary } from "@/server/queries/analytics";
import { closeRegister, openRegister } from "@/server/services/cash";
import { createExpense } from "@/server/services/expenses";
import { createSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let registerId = "";
const TZ = "Africa/Dakar";
const ymd = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const scope = () => ({ salonId: f.salon.id, tz: TZ });
const cash = async () => (await getCurrentCash(scope()))!.expected;
const dayRange = () => ({
  start: new Date(Date.now() - 24 * 3600 * 1000),
  end: new Date(Date.now() + 25 * 3600 * 1000),
});

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  registerId = (await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 2000 }))).id;
});

describe("dépense payée avec la réserve des jours précédents", () => {
  const expense = (paidFromRegister: boolean, amount = 15000) => ({
    categoryId: f.expenseCategories.PRODUCTS.id,
    amount,
    date: ymd(),
    description: "Mèches",
    paymentMethod: "CASH" as const,
    paidFromRegister,
  });

  it("payée avec le tiroir, elle est refusée si le tiroir ne suffit pas, avec la solution", async () => {
    await expect(inTx(f.ownerCtx, (ctx) => createExpense(ctx, expense(true)))).rejects.toThrow(
      /ne contient que 2 000 FCFA.*Réserve/,
    );
    await expect(inTx(f.cashierCtx, (ctx) => createExpense(ctx, expense(true)))).rejects.toThrow(/Demandez au gérant/);
  });

  it("payée avec la réserve, elle compte dans les dépenses sans toucher au tiroir", async () => {
    const before = await getSummary(scope(), dayRange());
    const drawer = await cash();
    const row = await inTx(f.ownerCtx, (ctx) => createExpense(ctx, expense(false)));
    expect(row).toMatchObject({ paymentMethod: "CASH", paidFromRegister: false });
    expect(await cash()).toBe(drawer);
    const after = await getSummary(scope(), dayRange());
    expect(after.expenses).toBe(before.expenses + 15000);
  });
});

describe("encaissements de la journée par moyen de paiement", () => {
  it("donne le total par moyen et la liste des paiements Wave / OM avec leur référence", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "WAVE", amount: 5000, reference: "WV-123" }],
      }),
    );
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 2, employeeId: f.employees.awa.id }],
        payments: [
          { method: "ORANGE_MONEY", amount: 6000 },
          { method: "CASH", amount: 4000 },
        ],
      }),
    );
    const res = await getRegisterPayments({ salonId: f.salon.id }, registerId);
    const total = (m: string) => res.byMethod.find((r) => r.method === m);
    expect(total("WAVE")).toMatchObject({ amount: 5000, count: 1 });
    expect(total("ORANGE_MONEY")).toMatchObject({ amount: 6000, count: 1 });
    expect(total("CASH")).toMatchObject({ amount: 4000, count: 1 });
    expect(res.digital).toHaveLength(2);
    expect(res.digital.find((p) => p.method === "WAVE")).toMatchObject({
      amount: 5000,
      reference: "WV-123",
      customerName: expect.stringContaining(f.customer.firstName),
    });
  });

  it("une journée fermée garde son détail", async () => {
    await inTx(f.cashierCtx, (ctx) => closeRegister(ctx, { countedAmount: 6000 }));
    const res = await getRegisterPayments({ salonId: f.salon.id }, registerId);
    expect(res.digital).toHaveLength(2);
  });
});
