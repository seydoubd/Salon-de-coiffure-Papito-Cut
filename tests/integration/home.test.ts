import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { commissions, saleItems, sales } from "@/server/db/schema";
import { listSales } from "@/server/queries/records";
import { openRegister } from "@/server/services/cash";
import { createSale, refundSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
});

describe("prestations à domicile", () => {
  let saleId = "";

  it("ajoute les frais de déplacement au total, sans commission", async () => {
    const price = f.services.brushing.price;
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        home: { travelFee: 2000, address: "Ouakam, cité Avion" },
        payments: [{ method: "WAVE", amount: price + 2000 }],
      }),
    );
    saleId = sale.id;
    expect(sale.total).toBe(price + 2000);
    const [row] = await db.select().from(sales).where(eq(sales.id, sale.id));
    expect(row.atHome).toBe(true);
    expect(row.travelFee).toBe(2000);
    expect(row.homeAddress).toBe("Ouakam, cité Avion");
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const [com] = await db.select().from(commissions).where(eq(commissions.saleItemId, item.id));
    expect(com.baseAmount).toBe(price);
  });

  it("refuse un paiement qui oublie les frais", async () => {
    await expect(
      inTx(f.cashierCtx, (ctx) =>
        createSale(ctx, {
          items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
          home: { travelFee: 2000, address: null },
          payments: [{ method: "WAVE", amount: f.services.brushing.price }],
        }),
      ),
    ).rejects.toThrow();
  });

  it("le remboursement total n'impute pas les frais aux prestations", async () => {
    const price = f.services.brushing.price;
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId, amount: price + 2000, method: "WAVE", reason: "Client absent" }),
    );
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, saleId));
    expect(item.refundedAmount).toBe(price);
    const [row] = await db.select().from(sales).where(eq(sales.id, saleId));
    expect(row.status).toBe("REFUNDED");
  });

  it("les ventes se filtrent par lieu", async () => {
    const home = await listSales(f.salon.id, { place: "domicile" });
    const salon = await listSales(f.salon.id, { place: "salon" });
    expect(home.rows.map((r) => r.id)).toContain(saleId);
    expect(salon.rows.map((r) => r.id)).not.toContain(saleId);
  });
});
