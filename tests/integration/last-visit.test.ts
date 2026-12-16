import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { customers } from "@/server/db/schema";
import { openRegister } from "@/server/services/cash";
import { cancelSale, correctSale, createSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let seq = 0;

const OLD = new Date("2026-10-01T10:00:00.123Z");
const RECENT = new Date("2026-11-20T15:30:00.456Z");

async function newCustomer() {
  seq++;
  const [c] = await db
    .insert(customers)
    .values({ salonId: f.salon.id, firstName: `C${seq}`, phone: `70 700 ${String(seq).padStart(2, "0")} 00` })
    .returning();
  return c;
}

const sell = (customerId: string, at: Date) =>
  inTx(f.cashierCtx, (ctx) =>
    createSale(
      ctx,
      {
        customerId,
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 5000 }],
      },
      { at },
    ),
  );

const lastVisit = async (id: string) =>
  (await db.select({ at: customers.lastVisitAt }).from(customers).where(eq(customers.id, id)))[0].at;

const cancel = (saleId: string) => inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId, reason: "Erreur de saisie" }));

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
});

describe("dernière visite après une annulation ou une correction", () => {
  it("annuler la dernière vente revient à la précédente, puis à aucune", async () => {
    const c = await newCustomer();
    const first = await sell(c.id, OLD);
    const second = await sell(c.id, RECENT);
    await cancel(second.id);
    expect(await lastVisit(c.id)).toEqual(OLD);
    await cancel(first.id);
    expect(await lastVisit(c.id)).toBeNull();
  });

  it("changer le client d'une vente recalcule la dernière visite de l'ancien client", async () => {
    const wrong = await newCustomer();
    const right = await newCustomer();
    await sell(wrong.id, OLD);
    const sale = await sell(wrong.id, RECENT);
    await inTx(f.ownerCtx, (ctx) =>
      correctSale(ctx, { saleId: sale.id, customerId: right.id, reason: "Mauvais client" }),
    );
    expect(await lastVisit(wrong.id)).toEqual(OLD);
    expect(await lastVisit(right.id)).toEqual(RECENT);
  });
});
