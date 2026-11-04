import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { products, sales } from "@/server/db/schema";
import { dayRange, shiftYmd, toYmd } from "@/lib/domain/dates";
import { getRecentServiceIds } from "@/server/queries/records";
import { getProductSales, listSupplierBalances } from "@/server/queries/stock";
import { openRegister } from "@/server/services/cash";
import { createSale } from "@/server/services/sales";
import { saveProduct, setProductsConsignment } from "@/server/services/stock";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
});

const product = (name: string, extra: Record<string, unknown>) => ({
  name,
  categoryId: null,
  salePrice: 10000,
  purchasePrice: 0,
  alertThreshold: 0,
  sku: "",
  commissionPercent: null,
  isActive: true,
  initialStock: 10,
  consignment: false,
  supplierName: "",
  supplierShareType: "AMOUNT" as const,
  supplierShareValue: 0,
  ...extra,
});

describe("vente oubliée saisie plus tard", () => {
  it("est enregistrée au jour choisi", async () => {
    const tz = f.salon.timezone;
    const twoDaysAgo = shiftYmd(toYmd(new Date(), tz), -2);
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        saleDate: twoDaysAgo,
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: f.services.brushing.price }],
      }),
    );
    const [row] = await db.select().from(sales).where(eq(sales.id, sale.id));
    expect(toYmd(row.createdAt, tz)).toBe(twoDaysAgo);
  });

  it("refuse une date trop ancienne ou future", async () => {
    const today = toYmd(new Date(), f.salon.timezone);
    for (const saleDate of [shiftYmd(today, -10), shiftYmd(today, 1)]) {
      await expect(
        inTx(f.cashierCtx, (ctx) =>
          createSale(ctx, {
            saleDate,
            items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
            payments: [{ method: "CASH", amount: f.services.brushing.price }],
          }),
        ),
      ).rejects.toThrow(/futur|jours en arrière/);
    }
  });
});

describe("comptabilité des produits : part du vendeur et marge", () => {
  it("sépare ce qui revient au vendeur et la marge du salon", async () => {
    const huile = await inTx(f.ownerCtx, (ctx) => saveProduct(ctx, product("Huile", { purchasePrice: 6000 })));
    const brume = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(ctx, product("Brume", { consignment: true, supplierName: "Awa Parfums", supplierShareValue: 7000 })),
    );
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [
          { productId: huile.id, quantity: 2 },
          { productId: brume.id, quantity: 1 },
        ],
        payments: [{ method: "CASH", amount: 30000 }],
      }),
    );
    const { lines, totals } = await getProductSales(
      { salonId: f.salon.id, tz: f.salon.timezone },
      dayRange(toYmd(new Date(), f.salon.timezone), f.salon.timezone),
    );
    const byName = Object.fromEntries(lines.map((l) => [l.name, l]));
    expect(byName.Huile).toMatchObject({ quantity: 2, revenue: 20000, cost: 12000, margin: 8000, consignment: false });
    expect(byName.Brume).toMatchObject({ quantity: 1, revenue: 10000, cost: 7000, margin: 3000, consignment: true });
    expect(totals).toMatchObject({ revenue: 30000, cost: 19000, margin: 11000 });
  });
});

describe("produit passé en dépôt-vente après coup", () => {
  it("ses ventes du mois deviennent dues au déposant, au prix d'achat saisi", async () => {
    const parfum = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(ctx, product("Parfum", { salePrice: 15000, purchasePrice: 9000 })),
    );
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ productId: parfum.id, quantity: 2 }],
        payments: [{ method: "CASH", amount: 30000 }],
      }),
    );
    await inTx(f.ownerCtx, (ctx) =>
      saveProduct(
        ctx,
        product("Parfum", {
          salePrice: 15000,
          purchasePrice: 9000,
          consignment: true,
          supplierName: "Fatou Senteurs",
          supplierShareValue: 9000,
        }),
        parfum.id,
      ),
    );
    const balances = await listSupplierBalances(f.salon.id);
    expect(balances.find((b) => b.name === "Fatou Senteurs")).toMatchObject({ units: 2, owed: 18000, balance: 18000 });
    const { lines } = await getProductSales(
      { salonId: f.salon.id, tz: f.salon.timezone },
      dayRange(toYmd(new Date(), f.salon.timezone), f.salon.timezone),
    );
    expect(lines.find((l) => l.name === "Parfum")).toMatchObject({ cost: 18000, margin: 12000, consignment: true });
  });
});

describe("produit retiré du dépôt-vente", () => {
  it("ses ventes reviennent au salon et ne sont plus dues au déposant", async () => {
    const huile = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(
        ctx,
        product("Huile pousse", { consignment: true, supplierName: "Vendeur Erreur", supplierShareValue: 6000 }),
      ),
    );
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, { items: [{ productId: huile.id, quantity: 1 }], payments: [{ method: "CASH", amount: 10000 }] }),
    );
    expect((await listSupplierBalances(f.salon.id)).find((b) => b.name === "Vendeur Erreur")?.balance).toBe(6000);
    await inTx(f.ownerCtx, (ctx) => saveProduct(ctx, product("Huile pousse", { purchasePrice: 4000 }), huile.id));
    expect((await listSupplierBalances(f.salon.id)).find((b) => b.name === "Vendeur Erreur")?.balance ?? 0).toBe(0);
    const { lines } = await getProductSales(
      { salonId: f.salon.id, tz: f.salon.timezone },
      dayRange(toYmd(new Date(), f.salon.timezone), f.salon.timezone),
    );
    expect(lines.find((l) => l.name === "Huile pousse")).toMatchObject({
      cost: 4000,
      margin: 6000,
      consignment: false,
    });
  });
});

describe("onglet « Récentes » de la caisse", () => {
  it("liste les prestations vendues, la plus récente d'abord", async () => {
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: f.services.brushing.price }],
      }),
    );
    const ids = await getRecentServiceIds(f.salon.id);
    expect(ids[0]).toBe(f.services.brushing.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("plusieurs produits passés en dépôt-vente d'un coup", () => {
  it("le prix d'achat devient le prix du déposant ; un produit sans prix d'achat est laissé de côté", async () => {
    const a = await inTx(f.ownerCtx, (ctx) => saveProduct(ctx, product("Brume A", { purchasePrice: 2000 })));
    const b = await inTx(f.ownerCtx, (ctx) => saveProduct(ctx, product("Brume B", { purchasePrice: 0 })));
    const r = await inTx(f.ownerCtx, (ctx) =>
      setProductsConsignment(ctx, { productIds: [a.id, b.id], supplierName: "Vendeur Lot" }),
    );
    expect(r).toEqual({ done: ["Brume A"], skipped: ["Brume B"] });
    const [row] = await db.select().from(products).where(eq(products.id, a.id));
    expect(row).toMatchObject({ consignment: true, supplierShareAmount: 2000, salePrice: 10000 });
  });
});
