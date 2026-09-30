import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/domain/constants";
import { money, optionalText, positiveMoney, uuid } from "./common";

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const discountSchema = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal("AMOUNT"), value: money }),
    z.object({ type: z.literal("PERCENT"), value: z.number().int().min(0).max(10_000) }),
  ])
  .nullable()
  .optional()
  .transform((v) => v ?? null);

export const createSaleSchema = z.object({
  customerId: uuid.nullable().optional(),
  appointmentId: uuid.nullable().optional(),
  /** Ticket de file d'attente encaissé : il passe à « terminé ». */
  queueTicketId: uuid.nullable().optional(),
  items: z
    .array(
      z
        .object({
          /** Prestation vendue (ou réglée avec une carte si customerCardId est renseigné). */
          serviceId: uuid.optional(),
          /** Vente d'une carte d'abonnement. */
          cardPlanId: uuid.optional(),
          /** Produit vendu (sort du stock). */
          productId: uuid.optional(),
          customerCardId: uuid.nullable().optional(),
          /** Prestation réglée avec le forfait acheté dans cette même vente. */
          newCardPlanId: uuid.nullable().optional(),
          quantity: z.number().int().min(1).max(99),
          employeeId: uuid.nullable().optional(),
        })
        .refine((i) => [i.serviceId, i.cardPlanId, i.productId].filter(Boolean).length === 1, {
          error: "Ligne de panier invalide",
        })
        .refine((i) => !(i.productId && i.customerCardId), { error: "Un forfait ne règle pas un produit" })
        .refine((i) => !(i.cardPlanId && i.customerCardId), { error: "Une carte ne peut pas payer une autre carte" })
        .refine((i) => !i.newCardPlanId || (i.serviceId && !i.customerCardId), {
          error: "Seule une prestation peut être réglée avec le forfait acheté",
        }),
    )
    .min(1, { error: "Le panier est vide" })
    .max(50),
  discount: discountSchema,
  /** Prestation à domicile : frais de déplacement ajoutés au total (sans commission). */
  home: z
    .object({ travelFee: money, address: optionalText(200) })
    .nullable()
    .optional(),
  payments: z
    .array(
      z.object({
        method: paymentMethodSchema,
        amount: money,
        amountReceived: money.nullable().optional(),
        reference: optionalText(100),
      }),
    )
    .max(4),
  note: optionalText(500),
});

export const cancelSaleSchema = z.object({
  saleId: uuid,
  reason: z.string().trim().min(3, { error: "Indiquez le motif de l'annulation" }).max(500),
});

export const refundSaleSchema = z.object({
  saleId: uuid,
  amount: positiveMoney,
  method: paymentMethodSchema,
  reason: z.string().trim().min(3, { error: "Indiquez le motif du remboursement" }).max(500),
});

export const correctSaleSchema = z.object({
  saleId: uuid,
  customerId: uuid.nullable().optional(),
  items: z.array(z.object({ saleItemId: uuid, employeeId: uuid.nullable() })).optional(),
  note: optionalText(500).optional(),
  reason: z.string().trim().min(3, { error: "Indiquez le motif de la correction" }).max(500),
});
