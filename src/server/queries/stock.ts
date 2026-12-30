import "server-only";
import { aliasedTable, and, asc, desc, eq, gte, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { DateRange } from "@/lib/domain/dates";
import { supplierSharePer } from "@/lib/domain/consignment";
import { db } from "@/server/db";
import {
  productCategories,
  products,
  saleItems,
  sales,
  stockMovements,
  supplierPayouts,
  suppliers,
  users,
} from "@/server/db/schema";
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
      consignment: products.consignment,
      supplierName: suppliers.name,
      supplierShareAmount: products.supplierShareAmount,
      supplierShareRate: products.supplierShareRate,
    })
    .from(products)
    .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
    .leftJoin(suppliers, eq(suppliers.id, products.supplierId))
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
      // Le dépôt-vente appartient au fournisseur : il ne compte pas dans la valeur d'achat du stock.
      costValue:
        sql`coalesce(sum(case when ${products.consignment} then 0 else greatest(${products.stockQuantity}, 0) * ${products.purchasePrice} end), 0)`.mapWith(
          n,
        ),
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

/**
 * Ventes de produits d'une période : quantités, chiffre d'affaires net, part du vendeur et marge.
 * La part du vendeur est le prix d'achat (ou, en dépôt-vente, le prix du déposant) figé à la vente.
 */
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
      /** Vendu en dépôt-vente (versé au déposant), sinon acheté par le salon. */
      consignment: sql`bool_or(${saleItems.supplierId} is not null)`.mapWith(Boolean),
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

/**
 * Dépôt-vente : pour chaque fournisseur, sa part sur les ventes (hors ventes annulées
 * et lignes entièrement remboursées), les versements déjà faits et le solde à reverser.
 */
export async function listSupplierBalances(salonId: string) {
  const [owed, paid, withProducts, lastPayouts, soldLines, consignedProducts] = await Promise.all([
    db
      .select({
        supplierId: saleItems.supplierId,
        units: sql`coalesce(sum(${saleItems.quantity}), 0)`.mapWith(Number),
        revenue: sql`coalesce(sum(${saleItems.lineTotal}), 0)`.mapWith(Number),
        owed: sql`coalesce(sum(${saleItems.supplierShare}), 0)`.mapWith(Number),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(
        and(
          eq(saleItems.salonId, salonId),
          sql`${saleItems.supplierId} is not null`,
          ne(sales.status, "CANCELLED"),
          sql`${saleItems.refundedAmount} < ${saleItems.lineTotal}`,
        ),
      )
      .groupBy(saleItems.supplierId),
    db
      .select({
        supplierId: supplierPayouts.supplierId,
        paid: sql`coalesce(sum(${supplierPayouts.amount}), 0)`.mapWith(Number),
      })
      .from(supplierPayouts)
      .where(eq(supplierPayouts.salonId, salonId))
      .groupBy(supplierPayouts.supplierId),
    db
      .select({ supplierId: products.supplierId, count: sql`count(*)`.mapWith(Number) })
      .from(products)
      .where(and(eq(products.salonId, salonId), eq(products.consignment, true), isNull(products.deletedAt)))
      .groupBy(products.supplierId),
    db
      .select({
        supplierId: supplierPayouts.supplierId,
        at: sql<Date>`max(${supplierPayouts.createdAt})`.mapWith((v) => new Date(v)),
      })
      .from(supplierPayouts)
      .where(eq(supplierPayouts.salonId, salonId))
      .groupBy(supplierPayouts.supplierId),
    // Détail par produit vendu : quantité, chiffre d'affaires et part due au fournisseur.
    db
      .select({
        supplierId: saleItems.supplierId,
        productId: saleItems.productId,
        name: sql<string>`min(${saleItems.name})`,
        units: sql`coalesce(sum(${saleItems.quantity}), 0)`.mapWith(Number),
        revenue: sql`coalesce(sum(${saleItems.lineTotal}), 0)`.mapWith(Number),
        owed: sql`coalesce(sum(${saleItems.supplierShare}), 0)`.mapWith(Number),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(
        and(
          eq(saleItems.salonId, salonId),
          sql`${saleItems.supplierId} is not null`,
          ne(sales.status, "CANCELLED"),
          sql`${saleItems.refundedAmount} < ${saleItems.lineTotal}`,
        ),
      )
      .groupBy(saleItems.supplierId, saleItems.productId),
    db
      .select({
        id: products.id,
        supplierId: products.supplierId,
        name: products.name,
        salePrice: products.salePrice,
        stockQuantity: products.stockQuantity,
        supplierShareAmount: products.supplierShareAmount,
        supplierShareRate: products.supplierShareRate,
      })
      .from(products)
      .where(and(eq(products.salonId, salonId), eq(products.consignment, true), isNull(products.deletedAt))),
  ]);
  const ids = new Set([...owed, ...paid, ...withProducts].map((r) => r.supplierId).filter((v): v is string => !!v));
  if (!ids.size) return [];
  const rows = await db
    .select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone })
    .from(suppliers)
    .where(eq(suppliers.salonId, salonId));
  return rows
    .filter((s) => ids.has(s.id))
    .map((s) => {
      const o = owed.find((r) => r.supplierId === s.id);
      const p = paid.find((r) => r.supplierId === s.id)?.paid ?? 0;
      // Un produit par ligne : ceux du fournisseur encore en dépôt-vente (même sans vente), puis les
      // produits vendus qui n'y sont plus (supprimés ou repris par le salon).
      const sold = soldLines.filter((r) => r.supplierId === s.id);
      const items = consignedProducts
        .filter((c) => c.supplierId === s.id)
        .map((c) => {
          const l = sold.find((r) => r.productId === c.id);
          const price = c.salePrice ?? 0;
          return {
            productId: c.id as string | null,
            name: c.name,
            /** Prix d'achat : ce que le salon reverse au fournisseur par unité vendue. */
            buyPrice: supplierSharePer({ consignment: true, ...c }, price),
            salePrice: c.salePrice,
            stock: c.stockQuantity,
            units: l?.units ?? 0,
            owed: l?.owed ?? 0,
          };
        });
      for (const l of sold) {
        if (consignedProducts.some((c) => c.id === l.productId && c.supplierId === s.id)) continue;
        items.push({
          productId: l.productId,
          name: l.name,
          buyPrice: l.units ? Math.round(l.owed / l.units) : 0,
          salePrice: l.units ? Math.round(l.revenue / l.units) : null,
          stock: 0,
          units: l.units,
          owed: l.owed,
        });
      }
      items.sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
      return {
        ...s,
        items,
        products: withProducts.find((r) => r.supplierId === s.id)?.count ?? 0,
        units: o?.units ?? 0,
        revenue: o?.revenue ?? 0,
        owed: o?.owed ?? 0,
        paid: p,
        balance: (o?.owed ?? 0) - p,
        lastPayoutAt: lastPayouts.find((r) => r.supplierId === s.id)?.at ?? null,
      };
    })
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
}
export type SupplierBalance = Awaited<ReturnType<typeof listSupplierBalances>>[number];
