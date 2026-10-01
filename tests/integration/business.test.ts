import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { resolvePeriod } from "@/lib/domain/dates";
import { db } from "@/server/db";
import { auditLogs, cashMovements, commissions, sales, saleItems, services } from "@/server/db/schema";
import {
  getEmployeePerformance,
  getPaymentsByMethod,
  getSummary,
  getCurrentCash,
  getCustomerStats,
} from "@/server/queries/analytics";
import { saveAppointment } from "@/server/services/appointments";
import {
  addCashMovement,
  closeRegister,
  correctOpeningFloat,
  getOpenRegisterRow,
  getRegisterDetail,
  openRegister,
  getSuggestedOpeningFloat,
} from "@/server/services/cash";
import { saveService } from "@/server/services/catalog";
import { DomainError } from "@/server/services/context";
import { createExpense, deleteExpense } from "@/server/services/expenses";
import { payEmployee } from "@/server/services/payroll";
import { cancelSale, correctSale, createSale, refundSale } from "@/server/services/sales";
import { setUserPin } from "@/server/services/approval";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const today = () => resolvePeriod("today", "Africa/Dakar");
const scope = () => ({ salonId: f.salon.id, tz: "Africa/Dakar" });

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.ownerCtx, (ctx) => setUserPin(ctx, f.ownerCtx.userId, "2468"));
});

describe("workflow complet de caisse", () => {
  it("refuse une vente si la caisse est fermée", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ serviceId: f.services.knotless.id, quantity: 1, employeeId: f.employees.awa.id }],
          payments: [{ method: "WAVE", amount: 30000 }],
        }),
      ),
    ).rejects.toThrow(/caisse est fermée/);
  });

  it("ouvre la caisse avec un fond initial", async () => {
    await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 50000 }));
    const cash = await getCurrentCash(scope());
    expect(cash?.expected).toBe(50000);
    await expect(inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 1000 }))).rejects.toThrow(DomainError);
  });

  it("le propriétaire corrige le fond de caisse, avec une trace dans l'audit", async () => {
    await inTx(f.ownerCtx, (ctx) => correctOpeningFloat(ctx, { openingFloat: 45000 }));
    expect((await getCurrentCash(scope()))?.expected).toBe(45000);
    await inTx(f.ownerCtx, (ctx) => correctOpeningFloat(ctx, { openingFloat: 50000 }));
    expect((await getCurrentCash(scope()))?.expected).toBe(50000);
    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.salonId, f.salon.id), eq(auditLogs.action, "cash.float.correct")));
    expect(logs.map((l) => l.metadata)).toEqual(
      expect.arrayContaining([
        { before: 50000, after: 45000 },
        { before: 45000, after: 50000 },
      ]),
    );
  });

  let firstSaleId = "";
  it("vente Knotless (Awa) + Soin (Fatou) payée par Wave", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [
          { serviceId: f.services.knotless.id, quantity: 1, employeeId: f.employees.awa.id },
          { serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.fatou.id },
        ],
        payments: [{ method: "WAVE", amount: 35000, reference: "WAVE-001" }],
      }),
    );
    firstSaleId = res.id;
    expect(res.total).toBe(35000);
    expect(res.number).toBe(1);

    const summary = await getSummary(scope(), today());
    expect(summary.revenue).toBe(35000);
    expect(summary.services).toBe(2);
    expect(summary.customers).toBe(1);

    const perf = await getEmployeePerformance(scope(), today());
    const awa = perf.rows.find((r) => r.employee.firstName === "Awa")!;
    const fatou = perf.rows.find((r) => r.employee.firstName === "Fatou")!;
    expect(awa.revenue).toBe(30000);
    expect(awa.commissions).toBe(9000); // taux prestation 30 %
    expect(fatou.revenue).toBe(5000);
    expect(fatou.commissions).toBe(1250); // taux prestation 25 %

    // Wave : pas de mouvement en caisse physique
    expect((await getCurrentCash(scope()))?.expected).toBe(50000);
    const methods = await getPaymentsByMethod(scope(), today());
    expect(methods.find((m) => m.method === "WAVE")?.amount).toBe(35000);
  });

  it("le prix vendu est figé : un changement de prix n'affecte pas les ventes passées", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      saveService(
        ctx,
        {
          name: "Knotless Braids",
          categoryId: f.services.knotless.categoryId,
          price: 35000,
          durationMinutes: 180,
          commissionPercent: 30,
          description: null,
          isActive: true,
        },
        f.services.knotless.id,
      ),
    );
    const [item] = await db
      .select()
      .from(saleItems)
      .where(and(eq(saleItems.saleId, firstSaleId), eq(saleItems.serviceId, f.services.knotless.id)));
    expect(item.unitPrice).toBe(30000);
    const [svc] = await db.select().from(services).where(eq(services.id, f.services.knotless.id));
    expect(svc.price).toBe(35000);
  });

  it("espèces avec monnaie rendue : seul le montant dû entre en caisse", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.mariama.id }],
        payments: [{ method: "CASH", amount: 5000, amountReceived: 10000 }],
      }),
    );
    expect((await getCurrentCash(scope()))?.expected).toBe(55000);
    // Mariama est au salaire fixe : pas de commission
    const perf = await getEmployeePerformance(scope(), today());
    expect(perf.rows.find((r) => r.employee.firstName === "Mariama")?.commissions).toBe(0);
  });

  it("paiement mixte + réduction + quantité", async () => {
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [
          { serviceId: f.services.soin.id, quantity: 2, employeeId: f.employees.fatou.id },
          { serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id },
        ],
        discount: { type: "PERCENT", value: 1000 },
        approvalPin: "2468",
        payments: [
          { method: "CASH", amount: 6500, amountReceived: 7000 },
          { method: "ORANGE_MONEY", amount: 7000 },
        ],
      }),
    );
    expect(res.total).toBe(13500);
    expect((await getCurrentCash(scope()))?.expected).toBe(61500);
    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, res.id));
    expect(items.reduce((a, i) => a + i.lineTotal, 0)).toBe(13500);
    const soin = items.find((i) => i.name === "Soin profond")!;
    expect(soin.lineTotal).toBe(9000);
    expect(soin.commissionAmount).toBe(2250);
    // Awa (commission 20 %), brushing sans taux spécifique → taux employé
    const brushing = items.find((i) => i.name === "Brushing")!;
    expect(brushing.commissionRate).toBe(2000);
    expect(brushing.commissionAmount).toBe(900);
  });

  it("paiement insuffisant refusé, rien n'est enregistré", async () => {
    const before = await db.select().from(sales);
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: null }],
          payments: [{ method: "CASH", amount: 4000 }],
        }),
      ),
    ).rejects.toThrow(/il reste/);
    expect((await db.select().from(sales)).length).toBe(before.length);
  });

  it("carte bancaire", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CARD", amount: 5000 }],
      }),
    );
    const methods = await getPaymentsByMethod(scope(), today());
    expect(methods.find((m) => m.method === "CARD")?.amount).toBe(5000);
  });

  it("annulation : CA, commissions et caisse sont corrigés", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.fatou.id }],
        payments: [{ method: "CASH", amount: 5000 }],
      }),
    );
    const before = await getSummary(scope(), today());
    const cashBefore = (await getCurrentCash(scope()))!.expected;
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: sale.id, reason: "Erreur de saisie" }));
    const after = await getSummary(scope(), today());
    expect(after.revenue).toBe(before.revenue - 5000);
    expect((await getCurrentCash(scope()))!.expected).toBe(cashBefore - 5000);
    const [row] = await db.select().from(sales).where(eq(sales.id, sale.id));
    expect(row.status).toBe("CANCELLED");
    const coms = await db
      .select()
      .from(commissions)
      .innerJoin(saleItems, eq(saleItems.id, commissions.saleItemId))
      .where(eq(saleItems.saleId, sale.id));
    expect(coms.every((c) => c.commissions.status === "CANCELLED")).toBe(true);
    await expect(inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: sale.id, reason: "encore" }))).rejects.toThrow(
      /déjà annulée/,
    );
  });

  it("remboursement partiel puis total", async () => {
    const perfBefore = await getEmployeePerformance(scope(), today());
    const awaBefore = perfBefore.rows.find((r) => r.employee.firstName === "Awa")!;
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: firstSaleId, amount: 7000, method: "WAVE", reason: "Geste commercial" }),
    );
    const [row] = await db.select().from(sales).where(eq(sales.id, firstSaleId));
    expect(row.status).toBe("PARTIALLY_REFUNDED");
    expect(row.refundedAmount).toBe(7000);
    const perf = await getEmployeePerformance(scope(), today());
    const awa = perf.rows.find((r) => r.employee.firstName === "Awa")!;
    expect(awa.revenue).toBe(awaBefore.revenue - 6000); // 30000/35000 × 7000
    expect(awa.commissions).toBe(awaBefore.commissions - 1800);
    await expect(
      inTx(f.ownerCtx, (ctx) =>
        refundSale(ctx, { saleId: firstSaleId, amount: 50000, method: "WAVE", reason: "trop" }),
      ),
    ).rejects.toThrow(/dépasser/);
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: firstSaleId, amount: 28000, method: "WAVE", reason: "Total" }),
    );
    const [row2] = await db.select().from(sales).where(eq(sales.id, firstSaleId));
    expect(row2.status).toBe("REFUNDED");
  });

  it("correction du coiffeur : commissions transférées", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.knotless.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "WAVE", amount: 35000 }],
      }),
    );
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    await inTx(f.ownerCtx, (ctx) =>
      correctSale(ctx, {
        saleId: sale.id,
        items: [{ saleItemId: item.id, employeeId: f.employees.fatou.id }],
        reason: "Mauvais coiffeur",
      }),
    );
    const coms = await db.select().from(commissions).where(eq(commissions.saleItemId, item.id));
    const active = coms.filter((c) => c.status !== "CANCELLED");
    expect(active).toHaveLength(1);
    expect(active[0].employeeId).toBe(f.employees.fatou.id);
    expect(active[0].amount).toBe(10500); // 30 % de 35 000 (taux prestation)
    const [updated] = await db.select().from(saleItems).where(eq(saleItems.id, item.id));
    expect(updated.employeeName).toBe("Fatou");
  });
});

describe("dépenses, caisse et commissions", () => {
  it("une dépense payée depuis la caisse réduit la caisse et le résultat", async () => {
    const before = await getSummary(scope(), today());
    const cashBefore = (await getCurrentCash(scope()))!.expected;
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar" }).format(new Date());
    const expense = await inTx(f.cashierCtx, (ctx) =>
      createExpense(ctx, {
        categoryId: f.expenseCategories.PRODUCTS.id,
        amount: 5000,
        date: ymd,
        description: "Shampoing",
        paymentMethod: "CASH",
        paidFromRegister: true,
      }),
    );
    const after = await getSummary(scope(), today());
    expect(after.expenses).toBe(before.expenses + 5000);
    expect(after.profit).toBe(before.profit - 5000);
    expect((await getCurrentCash(scope()))!.expected).toBe(cashBefore - 5000);

    await inTx(f.ownerCtx, (ctx) => deleteExpense(ctx, expense.id, "Doublon"));
    expect((await getSummary(scope(), today())).expenses).toBe(before.expenses);
    expect((await getCurrentCash(scope()))!.expected).toBe(cashBefore);
  });

  it("paie les commissions en attente → dépense Salaires", async () => {
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar" }).format(new Date());
    const perf = await getEmployeePerformance(scope(), today());
    const awa = perf.rows.find((r) => r.employee.firstName === "Awa")!;
    expect(awa.pendingCommissions).toBeGreaterThan(0);
    const res = await inTx(f.ownerCtx, (ctx) =>
      payEmployee(ctx, { employeeId: f.employees.awa.id, from: ymd, to: ymd, paymentMethod: "WAVE" }),
    );
    expect(res.netAmount).toBe(awa.pendingCommissions);
    const after = await getEmployeePerformance(scope(), today());
    expect(after.rows.find((r) => r.employee.firstName === "Awa")!.pendingCommissions).toBe(0);
    await expect(
      inTx(f.ownerCtx, (ctx) =>
        payEmployee(ctx, { employeeId: f.employees.awa.id, from: ymd, to: ymd, paymentMethod: "WAVE" }),
      ),
    ).rejects.toThrow(/Rien à payer/);
  });

  it("mouvements de caisse et fermeture avec écart", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      addCashMovement(ctx, { type: "IN", amount: 10000, description: "Appoint monnaie" }),
    );
    await inTx(f.cashierCtx, (ctx) => addCashMovement(ctx, { type: "OUT", amount: 2000, description: "Taxi" }));
    await expect(
      inTx(f.cashierCtx, (ctx) => addCashMovement(ctx, { type: "OUT", amount: 10_000_000, description: "Trop" })),
    ).rejects.toThrow(/pas assez/);
    const register = (await getOpenRegisterRow({ db, salonId: f.salon.id }))!;
    const detail = (await getRegisterDetail({ db, salonId: f.salon.id }, register.id))!;
    // 50 000 + 5 000 + 6 500 + 5 000 − 5 000 (annulation) − 5 000 + 5 000 (dépense annulée) + 10 000 − 2 000
    expect(detail.expected).toBe(69500);

    await expect(
      inTx(f.cashierCtx, (ctx) => closeRegister(ctx, { countedAmount: detail.expected - 3000, note: null })),
    ).rejects.toThrow(/justifié/);
    const closed = await inTx(f.cashierCtx, (ctx) =>
      closeRegister(ctx, { countedAmount: detail.expected - 3000, note: "Erreur de monnaie" }),
    );
    expect(closed.variance).toBe(-3000);
    expect(closed.expectedAmount).toBe(69500);
    expect(await getCurrentCash(scope())).toBeNull();
    const movements = await db.select().from(cashMovements).where(eq(cashMovements.cashRegisterId, register.id));
    expect(movements.length).toBeGreaterThan(0);
    // Le fond suggéré à la prochaine ouverture est le montant compté.
    expect(await getSuggestedOpeningFloat({ db, salonId: f.salon.id })).toBe(66500);
  });

  it("statistiques clients", async () => {
    const stats = await getCustomerStats(scope(), today());
    expect(stats.identified).toBe(1);
    expect(stats.newCount).toBe(1);
    expect(stats.anonymousSales).toBeGreaterThan(0);
  });
});

describe("rendez-vous", () => {
  it("refuse un double rendez-vous sur le même créneau", async () => {
    const base = {
      customerId: f.customer.id,
      serviceId: f.services.knotless.id,
      employeeId: f.employees.awa.id,
      date: "2030-01-15",
      durationMinutes: 180,
      status: "SCHEDULED" as const,
      notes: null,
    };
    await inTx(f.cashierCtx, (ctx) => saveAppointment(ctx, { ...base, time: "10:00" }));
    await expect(inTx(f.cashierCtx, (ctx) => saveAppointment(ctx, { ...base, time: "12:00" }))).rejects.toThrow(
      /déjà un rendez-vous/,
    );
    // Un autre coiffeur peut prendre le créneau
    await inTx(f.cashierCtx, (ctx) =>
      saveAppointment(ctx, { ...base, employeeId: f.employees.fatou.id, time: "12:00" }),
    );
    // Juste après la fin : autorisé
    await inTx(f.cashierCtx, (ctx) => saveAppointment(ctx, { ...base, time: "13:00" }));
  });
});
