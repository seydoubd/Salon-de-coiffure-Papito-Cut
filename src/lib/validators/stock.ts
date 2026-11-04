import { z } from "zod";
import { SUPPLIER_SHARE_TYPES } from "@/lib/domain/consignment";
import { EXPENSE_PAYMENT_METHODS, STOCK_ADJUST_MODES } from "@/lib/domain/constants";
import { money, optionalText, percent, positiveMoney, requiredText, uuid, ymd } from "./common";

const quantity = z.coerce
  .number({ error: "Quantité invalide" })
  .int({ error: "Quantité entière" })
  .min(0, { error: "Quantité positive" })
  .max(100_000, { error: "Quantité trop élevée" });

export const productSchema = z
  .object({
    name: requiredText("Nom", 80),
    categoryId: uuid.nullable(),
    salePrice: positiveMoney,
    purchasePrice: money,
    alertThreshold: quantity,
    sku: optionalText(60),
    /** null = pas de commission sur ce produit. */
    commissionPercent: percent.nullable(),
    isActive: z.boolean(),
    /** Quantité déjà en rayon à la création. */
    initialStock: quantity.default(0),
    /** Dépôt-vente : fournisseur et part qui lui revient à chaque vente. */
    consignment: z.boolean().default(false),
    supplierName: optionalText(80),
    supplierShareType: z.enum(SUPPLIER_SHARE_TYPES).default("AMOUNT"),
    supplierShareValue: z.coerce.number({ error: "Valeur invalide" }).min(0).default(0),
  })
  .superRefine((v, ctx) => {
    if (!v.consignment) return;
    if (!v.supplierName) ctx.addIssue({ code: "custom", message: "Nom du fournisseur requis", path: ["supplierName"] });
    if (v.supplierShareValue <= 0) {
      ctx.addIssue({ code: "custom", message: "Indiquez la part du fournisseur", path: ["supplierShareValue"] });
    } else if (v.supplierShareType === "PERCENT" && v.supplierShareValue > 100) {
      ctx.addIssue({ code: "custom", message: "Maximum 100 %", path: ["supplierShareValue"] });
    } else if (v.supplierShareType === "AMOUNT" && v.supplierShareValue > v.salePrice) {
      ctx.addIssue({ code: "custom", message: "Plus élevée que le prix de vente", path: ["supplierShareValue"] });
    } else if (v.supplierShareType === "AMOUNT" && !Number.isInteger(v.supplierShareValue)) {
      ctx.addIssue({ code: "custom", message: "Montant sans décimales", path: ["supplierShareValue"] });
    }
  });
export type ProductInput = z.input<typeof productSchema>;

/** Plusieurs produits confiés par un même vendeur passent en dépôt-vente d'un coup. */
export const bulkConsignmentSchema = z.object({
  productIds: z.array(uuid).min(1, { error: "Choisissez au moins un produit" }).max(500),
  supplierName: requiredText("Nom du vendeur", 80),
});
export type BulkConsignmentInput = z.input<typeof bulkConsignmentSchema>;

export const productCategorySchema = z.object({ name: requiredText("Nom", 40) });

/**
 * Réception de marchandise. Un achat payé est toujours une dépense du salon :
 * elle est créée automatiquement (sauf dépôt-vente, payé au fournisseur à la vente).
 */
export const receiveStockSchema = z.object({
  productId: uuid,
  quantity: quantity.refine((v) => v > 0, { error: "Quantité supérieure à 0" }),
  unitCost: money,
  supplier: optionalText(80),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).default("CASH"),
  paidFromRegister: z.boolean().default(false),
  date: ymd,
});
export type ReceiveStockInput = z.input<typeof receiveStockSchema>;

export const adjustStockSchema = z.object({
  productId: uuid,
  mode: z.enum(STOCK_ADJUST_MODES),
  /** Quantité retirée (perte, usage) ou quantité comptée (inventaire). */
  quantity,
  note: optionalText(200),
});
export type AdjustStockInput = z.input<typeof adjustStockSchema>;

/** Versement au fournisseur de sa part sur les ventes en dépôt-vente. */
export const paySupplierSchema = z.object({
  supplierId: uuid,
  amount: positiveMoney,
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
  paidFromRegister: z.boolean().default(false),
  date: ymd,
});
export type PaySupplierInput = z.input<typeof paySupplierSchema>;
