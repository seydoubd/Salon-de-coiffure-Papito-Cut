import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { saleItems, services } from "@/server/db/schema";
import { openRegister } from "@/server/services/cash";
import { deleteService, saveService } from "@/server/services/catalog";
import { createSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;

const newService = (name: string) =>
  inTx(f.ownerCtx, (ctx) =>
    saveService(ctx, {
      name,
      categoryId: f.services.brushing.categoryId,
      price: 4000,
      durationMinutes: 30,
      commissionPercent: null,
      isActive: true,
    }),
  );

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
});

describe("suppression d'une prestation", () => {
  it("jamais vendue : effacée pour de bon", async () => {
    const s = await newService("Teinture barbe");
    const res = await inTx(f.ownerCtx, (ctx) => deleteService(ctx, s.id));
    expect(res.permanent).toBe(true);
    expect(await db.select().from(services).where(eq(services.id, s.id))).toHaveLength(0);
  });

  it("déjà vendue : retirée de l'application, l'ancienne vente garde son nom et son prix", async () => {
    const s = await newService("Contour");
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: s.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 4000 }],
      }),
    );
    const res = await inTx(f.ownerCtx, (ctx) => deleteService(ctx, s.id));
    expect(res.permanent).toBe(false);
    const [row] = await db.select().from(services).where(eq(services.id, s.id));
    expect(row.deletedAt).not.toBeNull();
    const [item] = await db.select().from(saleItems).where(eq(saleItems.serviceId, s.id));
    expect(item).toMatchObject({ name: "Contour", unitPrice: 4000 });
    await expect(inTx(f.ownerCtx, (ctx) => deleteService(ctx, s.id))).rejects.toThrow(/introuvable/);
  });
});
