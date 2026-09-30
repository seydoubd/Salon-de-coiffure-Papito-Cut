import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { commissions, expenses, productCategories, products, saleItems, stockMovements } from "@/server/db/schema";
import { getProductSales, getStockSummary } from "@/server/queries/stock";
import { getCurrentCash } from "@/server/queries/analytics";
import { openRegister } from "@/server/services/cash";
import { DomainError } from "@/server/services/context";
import { cancelSale, createSale, refundSale } from "@/server/services/sales";
import { adjustStock, receiveStock, saveProduct } from "@/server/services/stock";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let gelId = "";
let jusId = "";

const stockOf = async (id: string) =>
  (await db.select({ q: products.stockQuantity }).from(products).where(eq(products.id, id)))[0].q;

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 50000 }));
});

describe("stock et vente de produits", () => {
  it("un nouveau salon a ses rayons produits coiffure, boissons et autres", async () => {
    const cats = await db.select().from(productCategories).where(eq(productCategories.salonId, f.salon.id));
    expect(cats.map((c) => c.name).sort()).toEqual(["Autres", "Boissons", "Produits coiffure"]);
  });

  it("crée un produit avec son stock de départ, tracé", async () => {
    const [cat] = await db.select().from(productCategories).where(eq(productCategories.name, "Produits coiffure"));
    const gel = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(ctx, {
        name: "Gel coiffant",
        categoryId: cat.id,
        salePrice: 3500,
        purchasePrice: 2000,
        alertThreshold: 3,
        sku: null,
        commissionPercent: 10,
        isActive: true,
        initialStock: 5,
      }),
    );
    gelId = gel.id;
    const jus = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(ctx, {
        name: "Bissap",
        categoryId: null,
        salePrice: 500,
        purchasePrice: 250,
        alertThreshold: 2,
        sku: null,
        commissionPercent: null,
        isActive: true,
        initialStock: 10,
      }),
    );
    jusId = jus.id;
    expect(await stockOf(gelId)).toBe(5);
    const moves = await db.select().from(stockMovements).where(eq(stockMovements.productId, gelId));
    expect(moves).toHaveLength(1);
    expect(moves[0].quantity).toBe(5);
  });

  it("vend produits et prestation ensemble : stock décompté, coût figé, commission produit", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [
          { serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.awa.id },
          { productId: gelId, quantity: 2, employeeId: f.employees.mariama.id },
          { productId: jusId, quantity: 3 },
        ],
        payments: [{ method: "CASH", amount: 5000 + 7000 + 1500 }],
      }),
    );
    expect(sale.total).toBe(13500);
    expect(await stockOf(gelId)).toBe(3);
    expect(await stockOf(jusId)).toBe(7);
    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const gel = items.find((i) => i.productId === gelId)!;
    expect(gel.itemType).toBe("PRODUCT");
    expect(gel.unitCost).toBe(2000);
    // Mariama est au fixe mais le produit donne 10 % au vendeur.
    const [com] = await db.select().from(commissions).where(eq(commissions.saleItemId, gel.id));
    expect(com.amount).toBe(700);
    const jus = items.find((i) => i.productId === jusId)!;
    expect(await db.select().from(commissions).where(eq(commissions.saleItemId, jus.id))).toHaveLength(0);

    const { totals } = await getProductSales({ salonId: f.salon.id, tz: f.salon.timezone }, todayRange());
    expect(totals).toMatchObject({ quantity: 5, revenue: 8500, cost: 4750, margin: 3750 });
  });

  it("l'annulation remet les produits en rayon", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, { items: [{ productId: jusId, quantity: 2 }], payments: [{ method: "CASH", amount: 1000 }] }),
    );
    expect(await stockOf(jusId)).toBe(5);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: sale.id, reason: "Erreur de saisie" }));
    expect(await stockOf(jusId)).toBe(7);
  });

  it("un remboursement complet remet le produit en stock, un partiel non", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, { items: [{ productId: gelId, quantity: 1 }], payments: [{ method: "WAVE", amount: 3500 }] }),
    );
    expect(await stockOf(gelId)).toBe(2);
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: sale.id, amount: 1000, method: "WAVE", reason: "Geste" }),
    );
    expect(await stockOf(gelId)).toBe(2);
    await inTx(f.ownerCtx, (ctx) =>
      refundSale(ctx, { saleId: sale.id, amount: 2500, method: "WAVE", reason: "Produit rendu" }),
    );
    expect(await stockOf(gelId)).toBe(3);
  });

  it("la réception augmente le stock, retient le prix d'achat et crée la dépense payée en caisse", async () => {
    const before = (await getCurrentCash({ salonId: f.salon.id, tz: f.salon.timezone }))!.expected;
    await inTx(f.ownerCtx, (ctx) =>
      receiveStock(ctx, {
        productId: gelId,
        quantity: 10,
        unitCost: 2200,
        supplier: "Grossiste Sandaga",
        asExpense: true,
        paymentMethod: "CASH",
        paidFromRegister: true,
        date: "2026-09-30",
      }),
    );
    expect(await stockOf(gelId)).toBe(13);
    const [p] = await db.select().from(products).where(eq(products.id, gelId));
    expect(p.purchasePrice).toBe(2200);
    const [move] = await db
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.productId, gelId), eq(stockMovements.type, "PURCHASE")));
    const [expense] = await db.select().from(expenses).where(eq(expenses.id, move.expenseId!));
    expect(expense.amount).toBe(22000);
    expect(expense.paidFromRegister).toBe(true);
    const after = (await getCurrentCash({ salonId: f.salon.id, tz: f.salon.timezone }))!.expected;
    expect(after).toBe(before - 22000);
  });

  it("perte, usage et inventaire sont tracés ; l'alerte compte les produits bas", async () => {
    await inTx(f.ownerCtx, (ctx) => adjustStock(ctx, { productId: jusId, mode: "LOSS", quantity: 2, note: "Périmé" }));
    expect(await stockOf(jusId)).toBe(5);
    await inTx(f.ownerCtx, (ctx) => adjustStock(ctx, { productId: jusId, mode: "COUNT", quantity: 1, note: null }));
    expect(await stockOf(jusId)).toBe(1);
    await expect(
      inTx(f.ownerCtx, (ctx) => adjustStock(ctx, { productId: jusId, mode: "COUNT", quantity: 1, note: null })),
    ).rejects.toThrow(DomainError);
    const summary = await getStockSummary(f.salon.id);
    expect(summary.low).toBe(1);
    expect(summary.costValue).toBe(13 * 2200 + 1 * 250);
  });
});

function todayRange() {
  const start = new Date(Date.now() - 24 * 3600_000);
  return { start, end: new Date(Date.now() + 3600_000) };
}
