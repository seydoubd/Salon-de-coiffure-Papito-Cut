import "server-only";
import { aliasedTable, and, asc, desc, eq, gte, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { DateRange } from "@/lib/domain/dates";
import { db } from "@/server/db";
import { productCategories, products, saleItems, sales, stockMovements, users } from "@/server/db/schema";
import type { Scope } from "./analytics";

const n = (v: unknown) => Number(v ?? 0);

export async function listProductCategories(salonId: string) {
  return db
    .select({
      id: productCategories.id,
      name: productCategories.name,
      color: productCategories.color,
      count:
        sql`(select count(*) from ${products} where ${products.categoryId} = ${productCategories.id} and ${products.deletedAt} is null)`.mapWith(
          n,
        ),
    })
    .from(productCategories)
    .where(eq(productCategories.salonId, salonId))
    .orderBy(asc(productCategories.sortOrder), asc(productCategories.name));
}

export async function listProducts(salonId: string, opts: { activeOnly?: boolean } = {}) {
  return db
    .select({
      id: products.id,
      name: products.name,
      sku: products.sku,
      categoryId: products.categoryId,
      categoryName: productCategories.name,
      categoryColor: productCategories.color,
      salePrice: products.salePrice,
      purchasePrice: products.purchasePrice,
      stockQuantity: products.stockQuantity,
      alertThreshold: products.alertThreshold,
      commissionRate: products.commissionRate,
      isActive: products.isActive,
    })
    .from(products)
    .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
    .where(
      and(
        eq(products.salonId, salonId),
        isNull(products.deletedAt),
        opts.activeOnly ? eq(products.isActive, true) : undefined,
      ),
    )
    .orderBy(asc(productCategories.sortOrder), asc(products.name));
}
export type ProductRow = Awaited<ReturnType<typeof listProducts>>[number];

/** Produits à racheter : stock au niveau du seuil d'alerte ou épuisé. */
export async function getLowStock(salonId: string, limit = 20) {
  return db
    .select({
      id: products.id,
      name: products.name,
      stockQuantity: products.stockQuantity,
      alertThreshold: products.alertThreshold,
    })
    .from(products)
    .where(
      and(
        eq(products.salonId, salonId),
        isNull(products.deletedAt),
        eq(products.isActive, true),
        or(lte(products.stockQuantity, 0), lte(products.stockQuantity, products.alertThreshold)),
      ),
    )
    .orderBy(asc(products.stockQuantity), asc(products.name))
    .limit(limit);
}

/** Valeur du stock (au prix d'achat et au prix de vente) et nombre d'alertes. */
export async function getStockSummary(salonId: string) {
  const [row] = await db
    .select({
      products: sql`count(*)`.mapWith(n),
      units: sql`coalesce(sum(greatest(${products.stockQuantity}, 0)), 0)`.mapWith(n),
      costValue: sql`coalesce(sum(greatest(${products.stockQuantity}, 0) * ${products.purchasePrice}), 0)`.mapWith(n),
      saleValue:
        sql`coalesce(sum(greatest(${products.stockQuantity}, 0) * coalesce(${products.salePrice}, 0)), 0)`.mapWith(n),
      low: sql`count(*) filter (where ${products.isActive} and (${products.stockQuantity} <= 0 or ${products.stockQuantity} <= ${products.alertThreshold}))`.mapWith(
        n,
      ),
    })
    .from(products)
    .where(and(eq(products.salonId, salonId), isNull(products.deletedAt)));
  return row;
}

export async function listStockMovements(salonId: string, opts: { productId?: string; limit?: number } = {}) {
  const author = aliasedTable(users, "author");
  return db
    .select({
      id: stockMovements.id,
      createdAt: stockMovements.createdAt,
      type: stockMovements.type,
      quantity: stockMovements.quantity,
      unitCost: stockMovements.unitCost,
      supplier: stockMovements.supplier,
      note: stockMovements.note,
      saleId: stockMovements.saleId,
      saleNumber: sales.number,
      expenseId: stockMovements.expenseId,
      productId: products.id,
      productName: products.name,
      userName: author.fullName,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(sales, eq(sales.id, stockMovements.saleId))
    .leftJoin(author, eq(author.id, stockMovements.createdById))
    .where(
      and(
        eq(stockMovements.salonId, salonId),
        opts.productId ? eq(stockMovements.productId, opts.productId) : undefined,
      ),
    )
    .orderBy(desc(stockMovements.createdAt))
    .limit(opts.limit ?? 100);
}
export type StockMovementRow = Awaited<ReturnType<typeof listStockMovements>>[number];

/** Ventes de produits d'une période : quantités, chiffre d'affaires net, coût d'achat et marge. */
export async function getProductSales({ salonId, db: x = db }: Scope, range: DateRange) {
  // Une ligne entièrement remboursée est revenue en rayon : ni coût ni quantité.
  const returned = sql`(${saleItems.lineTotal} > 0 and ${saleItems.refundedAmount} >= ${saleItems.lineTotal})`;
  const rows = await x
    .select({
      name: saleItems.name,
      category: sql`coalesce(${saleItems.categoryName}, 'Autres')`.mapWith(String),
      quantity: sql`coalesce(sum(case when ${returned} then 0 else ${saleItems.quantity} end), 0)`.mapWith(n),
      revenue: sql`coalesce(sum(${saleItems.lineTotal} - ${saleItems.refundedAmount}), 0)`.mapWith(n),
      cost: sql`coalesce(sum(case when ${returned} then 0 else coalesce(${saleItems.unitCost}, 0) * ${saleItems.quantity} end), 0)`.mapWith(
        n,
      ),
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(
      and(
        eq(sales.salonId, salonId),
        ne(sales.status, "CANCELLED"),
        gte(sales.createdAt, range.start),
        lt(sales.createdAt, range.end),
        eq(saleItems.itemType, "PRODUCT"),
      ),
    )
    .groupBy(saleItems.name, saleItems.categoryName)
    .orderBy(desc(sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`));
  const lines = rows.map((r) => ({ ...r, margin: r.revenue - r.cost }));
  const totals = lines.reduce(
    (a, r) => ({
      quantity: a.quantity + r.quantity,
      revenue: a.revenue + r.revenue,
      cost: a.cost + r.cost,
      margin: a.margin + r.margin,
    }),
    { quantity: 0, revenue: 0, cost: 0, margin: 0 },
  );
  return { lines, totals };
}
