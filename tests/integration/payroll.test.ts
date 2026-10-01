import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { commissions, employeeAdvances, expenses } from "@/server/db/schema";
import { getCurrentCash } from "@/server/queries/analytics";
import { getEmployeePayroll } from "@/server/queries/payroll";
import { openRegister } from "@/server/services/cash";
import { cancelAdvance, giveAdvance, payEmployee } from "@/server/services/payroll";
import { createSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const TZ = "Africa/Dakar";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const cash = async () => (await getCurrentCash({ salonId: f.salon.id, tz: TZ }))!.expected;
const payroll = (id: string) => getEmployeePayroll(f.salon.id, TZ, id, today, today);

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 100000 }));
  // Deux brushings de 5 000 par Awa.
  for (let i = 0; i < 2; i++) {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 5000 }],
      }),
    );
  }
});

describe("paie des coiffeurs", () => {
  let earned = 0;
  it("l'avance sort de la caisse et se déduit du solde", async () => {
    earned = (await payroll(f.employees.awa.id)).balance.commissionsAmount;
    expect(earned).toBeGreaterThan(0);
    const before = await cash();
    await inTx(f.ownerCtx, (ctx) =>
      giveAdvance(ctx, {
        employeeId: f.employees.awa.id,
        amount: 1000,
        date: today,
        paymentMethod: "CASH",
        paidFromRegister: true,
        note: "Transport",
      }),
    );
    expect(await cash()).toBe(before - 1000);
    const p = await payroll(f.employees.awa.id);
    expect(p.balance.advancesAmount).toBe(1000);
    expect(p.balance.net).toBe(earned + p.balance.fixedAmount - 1000);
  });

  it("une avance annulée remet l'argent en caisse", async () => {
    const adv = await inTx(f.ownerCtx, (ctx) =>
      giveAdvance(ctx, {
        employeeId: f.employees.awa.id,
        amount: 500,
        date: today,
        paymentMethod: "CASH",
        paidFromRegister: true,
      }),
    );
    const before = await cash();
    await inTx(f.ownerCtx, (ctx) => cancelAdvance(ctx, { id: adv.id, reason: "Erreur" }));
    expect(await cash()).toBe(before + 500);
    expect((await payroll(f.employees.awa.id)).balance.advancesAmount).toBe(1000);
  });

  it("payer : net = commissions + fixe − avances, en dépense Salaires, commissions et avances réglées", async () => {
    const payout = await inTx(f.ownerCtx, (ctx) =>
      payEmployee(ctx, {
        employeeId: f.employees.awa.id,
        from: today,
        to: today,
        fixedAmount: 0,
        paymentMethod: "WAVE",
      }),
    );
    expect(payout.netAmount).toBe(earned - 1000);
    const [exp] = await db.select().from(expenses).where(eq(expenses.id, payout.expenseId!));
    expect(exp.amount).toBe(earned - 1000);
    const pending = await db
      .select()
      .from(commissions)
      .where(and(eq(commissions.employeeId, f.employees.awa.id), eq(commissions.status, "PENDING")));
    expect(pending).toHaveLength(0);
    const after = await payroll(f.employees.awa.id);
    expect(after.balance.advancesAmount).toBe(0);
    expect(after.payouts).toHaveLength(1);
  });

  it("si les avances dépassent ce qui est dû, le reste est reporté", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 5000 }],
      }),
    );
    const owed = (await payroll(f.employees.awa.id)).balance.commissionsAmount;
    await inTx(f.ownerCtx, (ctx) =>
      giveAdvance(ctx, { employeeId: f.employees.awa.id, amount: owed + 3000, date: today, paymentMethod: "WAVE" }),
    );
    const payout = await inTx(f.ownerCtx, (ctx) =>
      payEmployee(ctx, { employeeId: f.employees.awa.id, from: today, to: today, paymentMethod: "CASH" }),
    );
    expect(payout.netAmount).toBe(0);
    expect(payout.carriedOver).toBe(3000);
    expect(payout.expenseId).toBeNull();
    const open = await db
      .select()
      .from(employeeAdvances)
      .where(and(eq(employeeAdvances.employeeId, f.employees.awa.id), eq(employeeAdvances.amount, 3000)));
    expect(open[0].payoutId).toBeNull();
    expect(open[0].expenseId).toBeNull();
  });
});
