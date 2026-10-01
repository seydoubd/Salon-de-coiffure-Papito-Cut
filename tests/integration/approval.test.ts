import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { auditLogs, sales } from "@/server/db/schema";
import { setUserPin } from "@/server/services/approval";
import { openRegister } from "@/server/services/cash";
import { cancelSale, createSale, refundSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const ownerId = () => f.ownerCtx.userId;

const brushing = () => ({
  items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
  payments: [{ method: "CASH" as const, amount: 5000 }],
});
const logs = (action: string) =>
  db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.salonId, f.salon.id), eq(auditLogs.action, action)));

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 50000 }));
  await inTx(f.ownerCtx, (ctx) => setUserPin(ctx, ownerId(), "4321"));
});

describe("code PIN du gérant", () => {
  it("un caissier ne peut pas accorder de réduction sans code", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          ...brushing(),
          discount: { type: "AMOUNT", value: 1000 },
          payments: [{ method: "CASH", amount: 4000 }],
        }),
      ),
    ).rejects.toThrow(/Code PIN du gérant requis/);
  });

  it("un code faux est refusé et compté dans le journal", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          ...brushing(),
          discount: { type: "AMOUNT", value: 1000 },
          payments: [{ method: "CASH", amount: 4000 }],
          approvalPin: "0000",
        }),
      ),
    ).rejects.toThrow(/incorrect/);
    expect(await logs("pin.failed")).toHaveLength(1);
  });

  it("avec le bon code : réduction acceptée et notée avec le nom du responsable", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        ...brushing(),
        discount: { type: "AMOUNT", value: 1000 },
        payments: [{ method: "CASH", amount: 4000 }],
        approvalPin: "4321",
      }),
    );
    expect(sale.total).toBe(4000);
    const [log] = (await logs("sale.discount")).filter((l) => l.entityId === sale.id);
    expect(log.userName).toBe("Caissier");
    expect(log.metadata).toMatchObject({ amount: 1000, approvedBy: f.ownerCtx.userName });
  });

  it("prix modifié : refusé sans code, appliqué et journalisé avec", async () => {
    const changed = {
      items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id, unitPrice: 3000 }],
      payments: [{ method: "CASH" as const, amount: 3000 }],
    };
    await expect(inTx(f.cashierCtx, (ctx) => createSale(ctx, changed))).rejects.toThrow(/Code PIN/);
    const sale = await inTx(f.cashierCtx, (ctx) => createSale(ctx, { ...changed, approvalPin: "4321" }));
    expect(sale.total).toBe(3000);
    const [log] = (await logs("sale.price_override")).filter((l) => l.entityId === sale.id);
    expect(log.metadata).toMatchObject({ amount: 2000 });
  });

  it("le propriétaire connecté n'a pas besoin de code", async () => {
    const sale = await inTx(f.ownerCtx, (ctx) =>
      createSale(ctx, {
        ...brushing(),
        discount: { type: "AMOUNT", value: 500 },
        payments: [{ method: "CASH", amount: 4500 }],
      }),
    );
    expect(sale.total).toBe(4500);
  });

  it("annulation et remboursement par un caissier : code obligatoire", async () => {
    const a = await inTx(f.cashierCtx, (ctx) => createSale(ctx, brushing()));
    await expect(inTx(f.cashierCtx, (ctx) => cancelSale(ctx, { saleId: a.id, reason: "Erreur" }))).rejects.toThrow(
      /Code PIN/,
    );
    await inTx(f.cashierCtx, (ctx) => cancelSale(ctx, { saleId: a.id, reason: "Erreur", approvalPin: "4321" }));
    const [row] = await db.select().from(sales).where(eq(sales.id, a.id));
    expect(row.status).toBe("CANCELLED");

    const b = await inTx(f.cashierCtx, (ctx) => createSale(ctx, brushing()));
    await inTx(f.cashierCtx, (ctx) =>
      refundSale(ctx, { saleId: b.id, amount: 2000, method: "CASH", reason: "Geste", approvalPin: "4321" }),
    );
    const [log] = (await logs("sale.refund")).filter((l) => l.entityId === b.id);
    expect(log.metadata).toMatchObject({ approvedBy: f.ownerCtx.userName });
  });

  it("deux responsables n'ont jamais le même code", async () => {
    await expect(inTx(f.ownerCtx, (ctx) => setUserPin(ctx, f.cashierCtx.userId, "1111"))).rejects.toThrow(
      /propriétaire et les gérants/,
    );
  });
});
