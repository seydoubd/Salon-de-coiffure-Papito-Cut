import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { cardRedemptions, customerCards, expenses, products, saleItems, stockMovements } from "@/server/db/schema";
import { getCustomerCards, getSharedCard } from "@/server/queries/cards";
import { listExpenses } from "@/server/queries/records";
import { listSupplierBalances } from "@/server/queries/stock";
import { adjustCardSessions, saveCardPlan } from "@/server/services/cards";
import { openRegister } from "@/server/services/cash";
import { cancelSale, createSale } from "@/server/services/sales";
import {
  createExpenseWithStock,
  deleteExpenseWithStock,
  paySupplier,
  receiveStock,
  saveProduct,
} from "@/server/services/stock";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let planId = "";
const stockOf = async (id: string) =>
  (await db.select({ q: products.stockQuantity }).from(products).where(eq(products.id, id)))[0].q;

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 50000 }));
  const plan = await inTx(f.ownerCtx, (ctx) =>
    saveCardPlan(ctx, {
      name: "6 brushings",
      price: 18000,
      sessions: 6,
      validityDays: null,
      serviceIds: [f.services.brushing.id],
      isActive: true,
    }),
  );
  planId = plan.id;
});

describe("forfait acheté et utilisé dans la même vente", () => {
  let saleId = "";
  it("la première séance est décomptée et la prestation facturée 0", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [
          { cardPlanId: planId, quantity: 1 },
          {
            serviceId: f.services.brushing.id,
            quantity: 1,
            employeeId: f.employees.awa.id,
            newCardPlanId: planId,
          },
        ],
        payments: [{ method: "CASH", amount: 18000 }],
      }),
    );
    saleId = sale.id;
    expect(sale.total).toBe(18000);
    const [card] = await db.select().from(customerCards).where(eq(customerCards.saleId, sale.id));
    expect(card.remainingSessions).toBe(5);
    const [line] = await db
      .select()
      .from(saleItems)
      .where(and(eq(saleItems.saleId, sale.id), eq(saleItems.itemType, "SERVICE")));
    expect(line.lineTotal).toBe(0);
    expect(line.customerCardId).toBe(card.id);
    // Commission sur la valeur d'une séance : 18 000 / 6 = 3 000.
    expect(line.commissionBase).toBe(3000);
    const uses = await db.select().from(cardRedemptions).where(eq(cardRedemptions.cardId, card.id));
    expect(uses).toHaveLength(1);
  });

  it("couvre aussi une prestation hors de la liste du forfait", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [
          { cardPlanId: planId, quantity: 1 },
          { serviceId: f.services.soin.id, quantity: 1, employeeId: f.employees.awa.id, newCardPlanId: planId },
        ],
        payments: [{ method: "CASH", amount: 18000 }],
      }),
    );
    expect(sale.total).toBe(18000);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: sale.id, reason: "Erreur de saisie" }));
  });

  it("l'annulation de la vente annule la carte", async () => {
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId, reason: "Erreur de saisie" }));
    const [card] = await db.select().from(customerCards).where(eq(customerCards.saleId, saleId));
    expect(card.status).toBe("CANCELLED");
  });
});

describe("correction manuelle et lien client", () => {
  let cardId = "";
  let token = "";
  beforeAll(async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: f.customer.id,
        items: [{ cardPlanId: planId, quantity: 1 }],
        payments: [{ method: "WAVE", amount: 18000 }],
      }),
    );
    const [card] = await db.select().from(customerCards).where(eq(customerCards.saleId, sale.id));
    cardId = card.id;
    token = card.shareToken;
  });

  it("le patron corrige les séances restantes, avec motif tracé", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      adjustCardSessions(ctx, { cardId, remainingSessions: 5, reason: "Première coupe non décomptée" }),
    );
    const cards = await getCustomerCards(f.salon.id, f.customer.id);
    const card = cards.find((c) => c.id === cardId)!;
    expect(card.remainingSessions).toBe(5);
    expect(card.adjustments[0]).toMatchObject({ previousSessions: 6, newSessions: 5 });
  });

  it("refuse plus de séances que le forfait n'en compte", async () => {
    await expect(
      inTx(f.ownerCtx, (ctx) => adjustCardSessions(ctx, { cardId, remainingSessions: 9, reason: "Test" })),
    ).rejects.toThrow(/6 séances/);
  });

  it("la page publique montre le solde, avec un jeton impossible à deviner", async () => {
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    const shared = await getSharedCard(token);
    expect(shared).toMatchObject({ remainingSessions: 5, totalSessions: 6, firstName: "Aïssatou" });
    expect(shared).not.toHaveProperty("pricePaid");
    expect(await getSharedCard("0".repeat(32))).toBeNull();
    expect(await getSharedCard("pas-un-jeton")).toBeNull();
  });
});

describe("dépenses et stock synchronisés", () => {
  let gelId = "";
  beforeAll(async () => {
    const gel = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(ctx, {
        name: "Gel",
        categoryId: null,
        salePrice: 3500,
        purchasePrice: 2000,
        alertThreshold: 2,
        sku: "",
        commissionPercent: null,
        isActive: true,
        initialStock: 0,
      }),
    );
    gelId = gel.id;
  });

  it("une réception payée crée toujours sa dépense", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      receiveStock(ctx, { productId: gelId, quantity: 4, unitCost: 2000, date: "2026-09-30" }),
    );
    const list = await listExpenses(f.salon.id, { from: "2026-09-01", to: "2026-10-31" });
    const row = list.rows.find((r) => r.stock.some((s) => s.productName === "Gel"))!;
    expect(row.amount).toBe(8000);
  });

  it("une dépense « Produits » fait entrer la marchandise en stock, et sa suppression l'en retire", async () => {
    const expense = await inTx(f.ownerCtx, (ctx) =>
      createExpenseWithStock(
        ctx,
        {
          categoryId: f.expenseCategories.PRODUCTS.id,
          amount: 12000,
          date: "2026-09-30",
          description: null,
          paymentMethod: "WAVE",
          paidFromRegister: false,
        },
        { productId: gelId, quantity: 6 },
      ),
    );
    expect(await stockOf(gelId)).toBe(10);
    const [p] = await db.select().from(products).where(eq(products.id, gelId));
    expect(p.purchasePrice).toBe(2000);
    await inTx(f.ownerCtx, (ctx) => deleteExpenseWithStock(ctx, expense.id, "Saisie en double"));
    expect(await stockOf(gelId)).toBe(4);
  });
});

describe("dépôt-vente", () => {
  let parfumId = "";
  let saleId = "";
  beforeAll(async () => {
    const p = await inTx(f.ownerCtx, (ctx) =>
      saveProduct(ctx, {
        name: "Parfum Oud",
        categoryId: null,
        salePrice: 10000,
        purchasePrice: 0,
        alertThreshold: 1,
        sku: "",
        commissionPercent: null,
        isActive: true,
        initialStock: 0,
        consignment: true,
        supplierName: "Moussa Parfums",
        supplierShareType: "PERCENT",
        supplierShareValue: 70,
      }),
    );
    parfumId = p.id;
  });

  it("la réception ne crée aucune dépense", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      receiveStock(ctx, { productId: parfumId, quantity: 5, unitCost: 5000, date: "2026-09-30" }),
    );
    expect(await stockOf(parfumId)).toBe(5);
    const [move] = await db
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.productId, parfumId), eq(stockMovements.type, "PURCHASE")));
    expect(move.expenseId).toBeNull();
  });

  it("chaque vente ajoute la part du fournisseur ; le salon garde le reste", async () => {
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        items: [{ productId: parfumId, quantity: 2 }],
        payments: [{ method: "CASH", amount: 20000 }],
      }),
    );
    saleId = sale.id;
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    expect(line.supplierShare).toBe(14000);
    expect(line.unitCost).toBe(7000);
    const [bal] = await listSupplierBalances(f.salon.id);
    expect(bal).toMatchObject({ name: "Moussa Parfums", units: 2, owed: 14000, balance: 14000 });
    // Détail par produit : prix d'achat (part du fournisseur), prix de vente, quantité et somme due.
    expect(bal.items).toEqual([
      { productId: parfumId, name: "Parfum Oud", buyPrice: 7000, salePrice: 10000, stock: 3, units: 2, owed: 14000 },
    ]);
  });

  it("verser une partie au fournisseur crée une dépense et baisse le solde", async () => {
    const [bal] = await listSupplierBalances(f.salon.id);
    await expect(
      inTx(f.ownerCtx, (ctx) =>
        paySupplier(ctx, { supplierId: bal.id, amount: 20000, paymentMethod: "CASH", date: "2026-09-30" }),
      ),
    ).rejects.toThrow(/solde/);
    const payout = await inTx(f.ownerCtx, (ctx) =>
      paySupplier(ctx, { supplierId: bal.id, amount: 10000, paymentMethod: "WAVE", date: "2026-09-30" }),
    );
    const [expense] = await db.select().from(expenses).where(eq(expenses.id, payout.expenseId!));
    expect(expense.amount).toBe(10000);
    expect((await listSupplierBalances(f.salon.id))[0].balance).toBe(4000);
    // Supprimer la dépense du versement : la somme redevient due.
    await inTx(f.ownerCtx, (ctx) => deleteExpenseWithStock(ctx, expense.id, "Erreur"));
    expect((await listSupplierBalances(f.salon.id))[0].balance).toBe(14000);
  });

  it("une vente annulée ne doit plus rien au fournisseur", async () => {
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId, reason: "Client parti" }));
    expect((await listSupplierBalances(f.salon.id))[0].balance).toBe(0);
    expect(await stockOf(parfumId)).toBe(5);
  });
});
