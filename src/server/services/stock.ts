import { and, asc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { nextCategoryColor } from "@/lib/domain/category-colors";
import { supplierSharePer } from "@/lib/domain/consignment";
import { STOCK_ADJUST_LABELS } from "@/lib/domain/constants";
import { dayStart, toYmd } from "@/lib/domain/dates";
import { bpsToPercent, percentToBps } from "@/lib/domain/money";
import {
  expenseCategories,
  productCategories,
  products,
  saleItems,
  sales,
  stockMovements,
  supplierPayouts,
  suppliers,
} from "@/server/db/schema";
import { expenseSchema, expenseStockSchema } from "@/lib/validators/expenses";
import {
  adjustStockSchema,
  bulkConsignmentSchema,
  paySupplierSchema,
  productCategorySchema,
  productSchema,
  receiveStockSchema,
} from "@/lib/validators/stock";
import { audit } from "./audit";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";
import { createExpense, deleteExpense, type Attachment } from "./expenses";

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
    consignment: input.consignment,
    supplierId: input.consignment ? await findOrCreateSupplier(ctx, input.supplierName!) : null,
    supplierShareAmount: input.consignment && input.supplierShareType === "AMOUNT" ? input.supplierShareValue : null,
    supplierShareRate:
      input.consignment && input.supplierShareType === "PERCENT" ? percentToBps(input.supplierShareValue) : null,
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
    // Produit passé en dépôt-vente : ses ventes du mois en cours sont dues au déposant
    // (le versement se fait en fin de mois).
    if (!before.consignment && row.consignment) {
      const moved = await moveMonthSalesToConsignment(ctx, row);
      if (moved) await audit(ctx, "product.consignment_backfill", "product", id, { name: row.name, lines: moved });
    }
    // Produit qui n'est pas (ou plus) en dépôt-vente : ses ventes reviennent au salon,
    // au prix d'achat, et ne sont plus dues à un déposant.
    if (before.consignment && !row.consignment) {
      const back = await ctx.db
        .update(saleItems)
        .set({ supplierId: null, supplierShare: null, unitCost: row.purchasePrice })
        .where(
          and(
            eq(saleItems.salonId, ctx.salonId),
            eq(saleItems.productId, id),
            sql`${saleItems.supplierId} is not null`,
          ),
        )
        .returning({ id: saleItems.id });
      if (back.length) {
        await audit(ctx, "product.consignment_removed", "product", id, { name: row.name, lines: back.length });
      }
    }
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

/**
 * Passe plusieurs produits en dépôt-vente pour un même vendeur. Le prix d'achat déjà saisi devient
 * le prix du déposant (la marge du salon ne change pas) et les ventes du mois lui sont rattachées.
 * Un produit sans prix d'achat ou sans prix de vente est laissé de côté.
 */
export async function setProductsConsignment(ctx: ServiceContext, raw: z.input<typeof bulkConsignmentSchema>) {
  const input = bulkConsignmentSchema.parse(raw);
  const rows = await ctx.db
    .select()
    .from(products)
    .where(and(eq(products.salonId, ctx.salonId), inArray(products.id, input.productIds), isNull(products.deletedAt)));
  const done: string[] = [];
  const skipped: string[] = [];
  for (const p of rows) {
    if (p.consignment) continue;
    if (!p.salePrice || p.purchasePrice <= 0) {
      skipped.push(p.name);
      continue;
    }
    await saveProduct(
      ctx,
      {
        name: p.name,
        categoryId: p.categoryId,
        salePrice: p.salePrice,
        purchasePrice: p.purchasePrice,
        alertThreshold: p.alertThreshold,
        sku: p.sku ?? "",
        commissionPercent: p.commissionRate === null ? null : bpsToPercent(p.commissionRate),
        isActive: p.isActive,
        consignment: true,
        supplierName: input.supplierName,
        supplierShareType: "AMOUNT",
        supplierShareValue: Math.min(p.purchasePrice, p.salePrice),
      },
      p.id,
    );
    done.push(p.name);
  }
  return { done, skipped };
}

/**
 * Rattache au déposant les ventes du mois en cours d'un produit qui vient de passer en dépôt-vente :
 * sa part (prix du déposant) remplace le prix d'achat comme coût. Renvoie le nombre de lignes.
 */
async function moveMonthSalesToConsignment(ctx: ServiceContext, product: typeof products.$inferSelect) {
  if (!product.supplierId) return 0;
  const monthStart = dayStart(`${toYmd(new Date(), ctx.timezone).slice(0, 8)}01`, ctx.timezone);
  const lines = await ctx.db
    .select({ id: saleItems.id, unitPrice: saleItems.unitPrice, quantity: saleItems.quantity })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(
      and(
        eq(saleItems.salonId, ctx.salonId),
        eq(saleItems.productId, product.id),
        isNull(saleItems.supplierId),
        ne(sales.status, "CANCELLED"),
        gte(sales.createdAt, monthStart),
      ),
    );
  for (const l of lines) {
    const share = supplierSharePer(product, l.unitPrice);
    await ctx.db
      .update(saleItems)
      .set({ supplierId: product.supplierId, supplierShare: share * l.quantity, unitCost: share })
      .where(eq(saleItems.id, l.id));
  }
  return lines.length;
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
  // Dépôt-vente : rien à payer maintenant, le fournisseur touche sa part à chaque vente.
  const unitCost = product.consignment ? 0 : input.unitCost;

  let expenseId: string | null = null;
  if (unitCost > 0) {
    const category = await productsExpenseCategory(ctx);
    const expense = await createExpense(ctx, {
      categoryId: category.id,
      amount: input.quantity * unitCost,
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
    unitCost: product.consignment ? null : unitCost,
    supplier: input.supplier,
    expenseId,
  });
  if (unitCost > 0 && unitCost !== product.purchasePrice) {
    await ctx.db.update(products).set({ purchasePrice: unitCost }).where(eq(products.id, product.id));
  }
  await audit(ctx, "stock.receive", "product", product.id, {
    name: product.name,
    quantity: input.quantity,
    unitCost,
    supplier: input.supplier,
    expense: !!expenseId,
    consignment: product.consignment,
  });
  return movement;
}

/** Catégorie de dépense des achats de marchandise. */
async function productsExpenseCategory(ctx: ServiceContext) {
  const cats = await ctx.db
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.salonId, ctx.salonId))
    .orderBy(asc(expenseCategories.sortOrder));
  const category = cats.find((c) => c.code === "PRODUCTS") ?? cats.find((c) => c.name === "Produits") ?? cats[0];
  if (!category) throw new DomainError("Aucune catégorie de dépense : créez-en une dans Dépenses.");
  return category;
}

async function findOrCreateSupplier(ctx: ServiceContext, name: string) {
  const [existing] = await ctx.db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(
      and(
        eq(suppliers.salonId, ctx.salonId),
        isNull(suppliers.deletedAt),
        sql`lower(${suppliers.name}) = lower(${name})`,
      ),
    );
  if (existing) return existing.id;
  const [row] = await ctx.db.insert(suppliers).values({ salonId: ctx.salonId, name }).returning({ id: suppliers.id });
  return row.id;
}

/* ───────────── Dépôt-vente : part des fournisseurs ───────────── */

/** Solde dû à un fournisseur : sa part sur les ventes non annulées, moins les versements. */
export async function supplierBalance(ctx: Pick<ServiceContext, "db" | "salonId">, supplierId: string) {
  const [[owed], [paid]] = await Promise.all([
    ctx.db
      .select({ v: sql<number>`coalesce(sum(${saleItems.supplierShare}), 0)`.mapWith(Number) })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(
        and(
          eq(saleItems.salonId, ctx.salonId),
          eq(saleItems.supplierId, supplierId),
          sql`${sales.status} <> 'CANCELLED'`,
          sql`${saleItems.refundedAmount} < ${saleItems.lineTotal}`,
        ),
      ),
    ctx.db
      .select({ v: sql<number>`coalesce(sum(${supplierPayouts.amount}), 0)`.mapWith(Number) })
      .from(supplierPayouts)
      .where(and(eq(supplierPayouts.salonId, ctx.salonId), eq(supplierPayouts.supplierId, supplierId))),
  ]);
  return { owed: owed.v, paid: paid.v, balance: owed.v - paid.v };
}

/** Verse au fournisseur tout ou partie de son solde ; le versement est une dépense « Produits ». */
export async function paySupplier(ctx: ServiceContext, raw: z.input<typeof paySupplierSchema>) {
  const input = paySupplierSchema.parse(raw);
  const [supplier] = await ctx.db
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.salonId, ctx.salonId)))
    .for("update");
  if (!supplier) throw new DomainError("Fournisseur introuvable.");
  const { balance } = await supplierBalance(ctx, supplier.id);
  if (input.amount > balance) {
    throw new DomainError(`Le solde dû à ${supplier.name} n'est que de ${balance} FCFA.`);
  }
  const category = await productsExpenseCategory(ctx);
  const expense = await createExpense(ctx, {
    categoryId: category.id,
    amount: input.amount,
    date: input.date,
    description: `Dépôt-vente : versement à ${supplier.name}`,
    paymentMethod: input.paymentMethod,
    paidFromRegister: input.paidFromRegister,
  });
  const [payout] = await ctx.db
    .insert(supplierPayouts)
    .values({
      salonId: ctx.salonId,
      supplierId: supplier.id,
      amount: input.amount,
      expenseId: expense.id,
      createdById: ctx.userId,
    })
    .returning();
  await audit(ctx, "supplier.payout", "supplier", supplier.id, { name: supplier.name, amount: input.amount });
  return payout;
}

/**
 * Dépense saisie dans Dépenses pour un achat de marchandise : si un produit est indiqué,
 * la quantité entre en stock (même mouvement qu'une réception, relié à la dépense).
 */
export async function createExpenseWithStock(
  ctx: ServiceContext,
  raw: z.input<typeof expenseSchema>,
  rawStock: z.input<typeof expenseStockSchema>,
  attachment: Attachment | null = null,
  opts: EffectiveAt = {},
) {
  const stock = expenseStockSchema.parse(rawStock);
  if (!stock) return createExpense(ctx, raw, attachment, opts);
  const product = await lockProduct(ctx, stock.productId);
  const expense = await createExpense(
    ctx,
    { ...raw, description: raw.description || `Achat : ${product.name} × ${stock.quantity}` },
    attachment,
    opts,
  );
  const unitCost = Math.round(expense.amount / stock.quantity);
  await moveStock(ctx, product.id, {
    type: "PURCHASE",
    quantity: stock.quantity,
    unitCost,
    expenseId: expense.id,
    ...(opts.at ? { createdAt: opts.at } : {}),
  });
  if (unitCost > 0 && unitCost !== product.purchasePrice) {
    await ctx.db.update(products).set({ purchasePrice: unitCost }).where(eq(products.id, product.id));
  }
  await audit(ctx, "stock.receive", "product", product.id, {
    name: product.name,
    quantity: stock.quantity,
    unitCost,
    expense: true,
  });
  return expense;
}

/** Supprime une dépense ; la marchandise qu'elle avait fait entrer en stock en ressort. */
export async function deleteExpenseWithStock(ctx: ServiceContext, expenseId: string, reason: string) {
  await deleteExpense(ctx, expenseId, reason);
  const linked = await ctx.db
    .select({ productId: stockMovements.productId, quantity: stockMovements.quantity })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.salonId, ctx.salonId),
        eq(stockMovements.expenseId, expenseId),
        eq(stockMovements.type, "PURCHASE"),
      ),
    );
  for (const m of linked) {
    await moveStock(ctx, m.productId, {
      type: "ADJUSTMENT",
      quantity: -m.quantity,
      note: `Dépense supprimée : ${reason}`.slice(0, 200),
    });
  }
  // Un versement fournisseur supprimé : la somme redevient due.
  await ctx.db
    .delete(supplierPayouts)
    .where(and(eq(supplierPayouts.salonId, ctx.salonId), eq(supplierPayouts.expenseId, expenseId)));
  return { reversed: linked.length };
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
