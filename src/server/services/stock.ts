import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { nextCategoryColor } from "@/lib/domain/category-colors";
import { STOCK_ADJUST_LABELS } from "@/lib/domain/constants";
import { percentToBps } from "@/lib/domain/money";
import { expenseCategories, productCategories, products, saleItems, stockMovements } from "@/server/db/schema";
import { adjustStockSchema, productCategorySchema, productSchema, receiveStockSchema } from "@/lib/validators/stock";
import { audit } from "./audit";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";
import { createExpense } from "./expenses";

/* ───────────── Rayons ───────────── */

export async function saveProductCategory(
  ctx: ServiceContext,
  raw: z.input<typeof productCategorySchema>,
  id?: string,
) {
  const input = productCategorySchema.parse(raw);
  if (id) {
    const [row] = await ctx.db
      .update(productCategories)
      .set({ name: input.name, updatedAt: new Date() })
      .where(and(eq(productCategories.id, id), eq(productCategories.salonId, ctx.salonId)))
      .returning();
    if (!row) throw new DomainError("Rayon introuvable.");
    await audit(ctx, "product_category.save", "product_category", id, { name: input.name });
    return row;
  }
  const existing = await ctx.db
    .select({ color: productCategories.color, sortOrder: productCategories.sortOrder })
    .from(productCategories)
    .where(eq(productCategories.salonId, ctx.salonId));
  const [row] = await ctx.db
    .insert(productCategories)
    .values({
      salonId: ctx.salonId,
      name: input.name,
      color: nextCategoryColor(existing.map((c) => c.color)),
      sortOrder: existing.reduce((m, c) => Math.max(m, c.sortOrder + 1), 0),
    })
    .returning();
  await audit(ctx, "product_category.save", "product_category", row.id, { name: input.name });
  return row;
}

/* ───────────── Produits ───────────── */

async function assertCategory(ctx: ServiceContext, categoryId: string | null) {
  if (!categoryId) return;
  const [cat] = await ctx.db
    .select({ id: productCategories.id })
    .from(productCategories)
    .where(and(eq(productCategories.id, categoryId), eq(productCategories.salonId, ctx.salonId)));
  if (!cat) throw new DomainError("Rayon introuvable.");
}

export async function saveProduct(ctx: ServiceContext, raw: z.input<typeof productSchema>, id?: string) {
  const input = productSchema.parse(raw);
  await assertCategory(ctx, input.categoryId);
  const values = {
    name: input.name,
    categoryId: input.categoryId,
    salePrice: input.salePrice,
    purchasePrice: input.purchasePrice,
    alertThreshold: input.alertThreshold,
    sku: input.sku,
    commissionRate: input.commissionPercent === null ? null : percentToBps(input.commissionPercent),
    isActive: input.isActive,
  };
  if (id) {
    const [before] = await ctx.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.salonId, ctx.salonId), isNull(products.deletedAt)));
    if (!before) throw new DomainError("Produit introuvable.");
    // Le stock ne se modifie pas ici : uniquement par réception, vente ou ajustement (tracés).
    const [row] = await ctx.db
      .update(products)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(products.id, id))
      .returning();
    if (before.salePrice !== values.salePrice) {
      await audit(ctx, "product.price_change", "product", id, {
        name: row.name,
        from: before.salePrice,
        to: values.salePrice,
      });
    } else {
      await audit(ctx, "product.update", "product", id, { name: row.name });
    }
    return row;
  }
  const [row] = await ctx.db
    .insert(products)
    .values({ ...values, salonId: ctx.salonId, stockQuantity: input.initialStock })
    .returning();
  if (input.initialStock > 0) {
    await ctx.db.insert(stockMovements).values({
      salonId: ctx.salonId,
      productId: row.id,
      type: "ADJUSTMENT",
      quantity: input.initialStock,
      unitCost: input.purchasePrice || null,
      note: "Stock de départ",
      createdById: ctx.userId,
    });
  }
  await audit(ctx, "product.create", "product", row.id, { name: row.name, stock: input.initialStock });
  return row;
}

/** Retrait du catalogue : l'historique des ventes et des mouvements est conservé. */
export async function archiveProduct(ctx: ServiceContext, id: string) {
  const [row] = await ctx.db
    .update(products)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(eq(products.id, id), eq(products.salonId, ctx.salonId), isNull(products.deletedAt)))
    .returning({ id: products.id, name: products.name });
  if (!row) throw new DomainError("Produit introuvable.");
  await audit(ctx, "product.archive", "product", id, { name: row.name });
}

async function lockProduct(ctx: ServiceContext, id: string) {
  const [row] = await ctx.db
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.salonId, ctx.salonId), isNull(products.deletedAt)))
    .for("update");
  if (!row) throw new DomainError("Produit introuvable.");
  return row;
}

async function moveStock(
  ctx: ServiceContext,
  productId: string,
  values: Omit<typeof stockMovements.$inferInsert, "salonId" | "productId">,
) {
  const [movement] = await ctx.db
    .insert(stockMovements)
    .values({ ...values, salonId: ctx.salonId, productId, createdById: ctx.userId })
    .returning();
  await ctx.db
    .update(products)
    .set({ stockQuantity: sql`${products.stockQuantity} + ${values.quantity}`, updatedAt: new Date() })
    .where(eq(products.id, productId));
  return movement;
}

/* ───────────── Réceptions et ajustements ───────────── */

/** Réception de marchandise : stock augmenté, dernier prix d'achat retenu, dépense optionnelle. */
export async function receiveStock(ctx: ServiceContext, raw: z.input<typeof receiveStockSchema>) {
  const input = receiveStockSchema.parse(raw);
  const product = await lockProduct(ctx, input.productId);

  let expenseId: string | null = null;
  if (input.asExpense) {
    const cats = await ctx.db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.salonId, ctx.salonId))
      .orderBy(asc(expenseCategories.sortOrder));
    const category = cats.find((c) => c.code === "PRODUCTS") ?? cats.find((c) => c.name === "Produits") ?? cats[0];
    if (!category) throw new DomainError("Aucune catégorie de dépense : créez-en une dans Dépenses.");
    const expense = await createExpense(ctx, {
      categoryId: category.id,
      amount: input.quantity * input.unitCost,
      date: input.date,
      description: `Réception : ${product.name} × ${input.quantity}${input.supplier ? ` (${input.supplier})` : ""}`,
      paymentMethod: input.paymentMethod,
      paidFromRegister: input.paidFromRegister,
    });
    expenseId = expense.id;
  }

  const movement = await moveStock(ctx, product.id, {
    type: "PURCHASE",
    quantity: input.quantity,
    unitCost: input.unitCost,
    supplier: input.supplier,
    expenseId,
  });
  if (input.unitCost > 0 && input.unitCost !== product.purchasePrice) {
    await ctx.db.update(products).set({ purchasePrice: input.unitCost }).where(eq(products.id, product.id));
  }
  await audit(ctx, "stock.receive", "product", product.id, {
    name: product.name,
    quantity: input.quantity,
    unitCost: input.unitCost,
    supplier: input.supplier,
    expense: !!expenseId,
  });
  return movement;
}

/** Perte, usage au salon ou inventaire compté : toujours tracé avec son motif. */
export async function adjustStock(ctx: ServiceContext, raw: z.input<typeof adjustStockSchema>) {
  const input = adjustStockSchema.parse(raw);
  const product = await lockProduct(ctx, input.productId);
  const delta = input.mode === "COUNT" ? input.quantity - product.stockQuantity : -input.quantity;
  if (delta === 0) {
    throw new DomainError(
      input.mode === "COUNT" ? `Le stock est déjà à ${product.stockQuantity}.` : "Indiquez une quantité.",
    );
  }
  const label = STOCK_ADJUST_LABELS[input.mode];
  const movement = await moveStock(ctx, product.id, {
    type: input.mode === "USAGE" ? "USAGE" : "ADJUSTMENT",
    quantity: delta,
    unitCost: product.purchasePrice || null,
    note: [label, input.note].filter(Boolean).join(" : "),
  });
  await audit(ctx, "stock.adjust", "product", product.id, {
    name: product.name,
    mode: input.mode,
    from: product.stockQuantity,
    to: product.stockQuantity + delta,
    note: input.note,
  });
  return movement;
}

/* ───────────── Ventes ───────────── */

/** Produits vendus : sortie de stock liée à chaque ligne. */
export async function applySaleStock(
  ctx: ServiceContext,
  saleId: string,
  items: Array<{ id: string; productId: string | null; quantity: number; unitCost: number | null }>,
  opts: EffectiveAt = {},
) {
  for (const it of items) {
    if (!it.productId) continue;
    await moveStock(ctx, it.productId, {
      type: "SALE",
      quantity: -it.quantity,
      unitCost: it.unitCost,
      saleId,
      saleItemId: it.id,
      ...(opts.at ? { createdAt: opts.at } : {}),
    });
  }
}

/** Annulation ou remboursement complet d'une ligne : les produits reviennent en rayon (une seule fois). */
export async function restoreSaleStock(ctx: ServiceContext, saleId: string, saleItemIds?: string[]) {
  const items = await ctx.db
    .select()
    .from(saleItems)
    .where(
      and(
        eq(saleItems.saleId, saleId),
        eq(saleItems.itemType, "PRODUCT"),
        saleItemIds ? inArray(saleItems.id, saleItemIds) : undefined,
      ),
    );
  if (!items.length) return;
  const returned = await ctx.db
    .select({ saleItemId: stockMovements.saleItemId })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.saleId, saleId),
        eq(stockMovements.type, "RETURN"),
        inArray(
          stockMovements.saleItemId,
          items.map((i) => i.id),
        ),
      ),
    );
  const done = new Set(returned.map((r) => r.saleItemId));
  for (const it of items) {
    if (!it.productId || done.has(it.id)) continue;
    await moveStock(ctx, it.productId, {
      type: "RETURN",
      quantity: it.quantity,
      unitCost: it.unitCost,
      saleId,
      saleItemId: it.id,
    });
  }
}
