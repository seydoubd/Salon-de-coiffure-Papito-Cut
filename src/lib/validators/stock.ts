import { z } from "zod";
import { EXPENSE_PAYMENT_METHODS, STOCK_ADJUST_MODES } from "@/lib/domain/constants";
import { money, optionalText, percent, positiveMoney, requiredText, uuid, ymd } from "./common";

const quantity = z.coerce
  .number({ error: "Quantité invalide" })
  .int({ error: "Quantité entière" })
  .min(0, { error: "Quantité positive" })
  .max(100_000, { error: "Quantité trop élevée" });

export const productSchema = z.object({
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
});
export type ProductInput = z.input<typeof productSchema>;

export const productCategorySchema = z.object({ name: requiredText("Nom", 40) });

/** Réception de marchandise, éventuellement enregistrée aussi en dépense. */
export const receiveStockSchema = z
  .object({
    productId: uuid,
    quantity: quantity.refine((v) => v > 0, { error: "Quantité supérieure à 0" }),
    unitCost: money,
    supplier: optionalText(80),
    asExpense: z.boolean().default(false),
    paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).default("CASH"),
    paidFromRegister: z.boolean().default(false),
    date: ymd,
  })
  .refine((v) => !v.asExpense || v.unitCost > 0, {
    error: "Indiquez le prix d'achat pour l'enregistrer en dépense",
    path: ["unitCost"],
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
