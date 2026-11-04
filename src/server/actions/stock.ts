"use server";
import type {
  AdjustStockInput,
  BulkConsignmentInput,
  PaySupplierInput,
  ProductInput,
  ReceiveStockInput,
} from "@/lib/validators/stock";
import {
  adjustStock,
  archiveProduct,
  paySupplier,
  receiveStock,
  saveProduct,
  saveProductCategory,
  setProductsConsignment,
} from "@/server/services/stock";
import { runAction } from "./run";

const revalidate = ["/stock", "/caisse", "/"];

export async function saveProductAction(input: ProductInput, id?: string) {
  return runAction(
    "stock.manage",
    async (ctx) => {
      const p = await saveProduct(ctx, input, id);
      return { id: p.id };
    },
    { revalidate },
  );
}

/** Produits confiés par un même vendeur : passage en dépôt-vente en une fois. */
export async function setProductsConsignmentAction(input: BulkConsignmentInput) {
  return runAction("stock.manage", (ctx) => setProductsConsignment(ctx, input), { revalidate });
}

export async function archiveProductAction(id: string) {
  return runAction(
    "stock.manage",
    async (ctx) => {
      await archiveProduct(ctx, id);
      return null;
    },
    { revalidate },
  );
}

export async function saveProductCategoryAction(input: { name: string }, id?: string) {
  return runAction(
    "stock.manage",
    async (ctx) => {
      const c = await saveProductCategory(ctx, input, id);
      return { id: c.id };
    },
    { revalidate },
  );
}

export async function receiveStockAction(input: ReceiveStockInput) {
  return runAction(
    "stock.manage",
    async (ctx) => {
      await receiveStock(ctx, input);
      return null;
    },
    { revalidate: [...revalidate, "/depenses"] },
  );
}

export async function adjustStockAction(input: AdjustStockInput) {
  return runAction(
    "stock.manage",
    async (ctx) => {
      await adjustStock(ctx, input);
      return null;
    },
    { revalidate },
  );
}

/** Dépôt-vente : versement au fournisseur (enregistré en dépense). */
export async function paySupplierAction(input: PaySupplierInput) {
  return runAction(
    "stock.manage",
    async (ctx) => {
      const p = await paySupplier(ctx, input);
      return { id: p.id };
    },
    { revalidate: [...revalidate, "/depenses"] },
  );
}
