import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { expenses, queueTickets, sales } from "@/server/db/schema";
import { openRegister } from "@/server/services/cash";
import { applyOfflineOp, createSaleOnce } from "@/server/services/offline";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const uuid = () => crypto.randomUUID();

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 10000 }));
});

const saleInput = () => ({
  customerId: null,
  items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
  payments: [{ method: "CASH" as const, amount: 5000 }],
});

describe("mode hors ligne", () => {
  it("une vente renvoyée après une coupure n'est enregistrée qu'une fois", async () => {
    const opId = uuid();
    const first = await inTx(f.cashierCtx, (ctx) => createSaleOnce(ctx, opId, saleInput()));
    const again = await inTx(f.cashierCtx, (ctx) => createSaleOnce(ctx, opId, saleInput()));
    expect(again.id).toBe(first.id);
    expect(again.duplicate).toBe(true);
    const rows = await db.select().from(sales).where(eq(sales.id, first.id));
    expect(rows).toHaveLength(1);
  });

  it("une vente gardée hors ligne garde l'heure réelle de l'encaissement", async () => {
    const at = new Date(Date.now() - 2 * 3600 * 1000);
    const op = { id: uuid(), kind: "sale" as const, createdAt: at.toISOString(), payload: saleInput() };
    const r = await inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, op));
    const [row] = await db.select().from(sales).where(eq(sales.id, r.id));
    expect(Math.abs(row.createdAt.getTime() - at.getTime())).toBeLessThan(1000);
    const dup = await inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, op));
    expect(dup.id).toBe(r.id);
  });

  it("une erreur métier annule l'opération : elle pourra être corrigée et renvoyée", async () => {
    const op = {
      id: uuid(),
      kind: "sale" as const,
      createdAt: new Date().toISOString(),
      payload: { ...saleInput(), payments: [{ method: "CASH" as const, amount: 100 }] },
    };
    await expect(inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, op))).rejects.toThrow();
    const ok = await inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, { ...op, payload: saleInput() }));
    expect(ok.id).toBeTruthy();
  });

  it("dépense du caissier : toujours payée depuis la caisse, une seule fois", async () => {
    const op = {
      id: uuid(),
      kind: "expense" as const,
      createdAt: new Date().toISOString(),
      payload: {
        categoryId: f.expenseCategories.PRODUCTS.id,
        amount: 2000,
        date: new Date().toISOString().slice(0, 10),
        description: "Eau",
        paymentMethod: "CASH",
        paidFromRegister: false,
        stock: null,
      },
    };
    const a = await inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, op));
    const b = await inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, op));
    expect(b.id).toBe(a.id);
    const [row] = await db.select().from(expenses).where(eq(expenses.id, a.id));
    expect(row.paidFromRegister).toBe(true);
  });

  it("ticket de file d'attente créé hors ligne", async () => {
    const op = {
      id: uuid(),
      kind: "ticket" as const,
      createdAt: new Date().toISOString(),
      payload: { customerName: "Moussa" },
    };
    const r = await inTx(f.cashierCtx, (ctx) => applyOfflineOp(ctx, op));
    const [t] = await db.select().from(queueTickets).where(eq(queueTickets.id, r.id));
    expect(t.customerName).toBe("Moussa");
  });
});
