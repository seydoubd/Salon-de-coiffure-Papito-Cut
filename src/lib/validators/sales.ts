import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/domain/constants";
import { money, optionalText, positiveMoney, uuid, ymd } from "./common";

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

/** Code PIN du propriétaire ou du gérant (4 à 6 chiffres). */
export const pinSchema = z.string().regex(/^\d{4,6}$/, { error: "Le code PIN compte 4 à 6 chiffres" });
const approvalPin = pinSchema.nullable().optional();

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
          /** Prix modifié en caisse (prestation ou produit), validé par le code PIN d'un responsable. */
          unitPrice: money.optional(),
          /** Prestation ou produit offert : ligne à 0, validée par le code PIN d'un responsable. */
          offered: z.boolean().optional(),
          /** Coupe offerte par la carte de fidélité : remise plafonnée, calculée par le serveur. */
          loyaltyReward: z.boolean().optional(),
        })
        .refine((i) => [i.serviceId, i.cardPlanId, i.productId].filter(Boolean).length === 1, {
          error: "Ligne de panier invalide",
        })
        .refine((i) => !(i.productId && i.customerCardId), { error: "Un forfait ne règle pas un produit" })
        .refine((i) => !(i.cardPlanId && i.customerCardId), { error: "Une carte ne peut pas payer une autre carte" })
        .refine((i) => !i.newCardPlanId || (i.serviceId && !i.customerCardId), {
          error: "Seule une prestation peut être réglée avec le forfait acheté",
        })
        .refine((i) => i.unitPrice === undefined || (!i.cardPlanId && !i.customerCardId && !i.newCardPlanId), {
          error: "Le prix d'un forfait ne se modifie pas en caisse",
        })
        .refine((i) => !i.offered || ((i.serviceId || i.productId) && !i.customerCardId && !i.newCardPlanId), {
          error: "Seule une prestation ou un produit payant peut être offert",
        })
        .refine(
          (i) =>
            !i.loyaltyReward ||
            (!!i.serviceId &&
              !i.customerCardId &&
              !i.newCardPlanId &&
              !i.offered &&
              i.unitPrice === undefined &&
              i.quantity === 1),
          { error: "La coupe offerte s'applique à une seule prestation payante" },
        ),
    )
    .min(1, { error: "Le panier est vide" })
    .max(50),
  discount: discountSchema,
  /** Vente oubliée saisie plus tard : jour de la prestation (vide = aujourd'hui). */
  saleDate: ymd.nullable().optional(),
  /** Prestation à domicile : frais de déplacement ajoutés au total (sans commission). */
  home: z
    .object({ travelFee: money, address: optionalText(200) })
    .nullable()
    .optional(),
  /** Bonus laissé par le client pour un coiffeur : encaissé en plus du total. */
  tip: z.object({ amount: positiveMoney, employeeId: uuid }).nullable().optional(),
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
  /** Le client paie plus tard : les paiements saisis (acompte) peuvent être inférieurs au total. */
  payLater: z.boolean().optional().default(false),
  note: optionalText(500),
  approvalPin,
});

/** Règlement (total ou partiel) du reste dû d'une vente « payer plus tard ». */
export const settleDueSchema = z.object({
  saleId: uuid,
  method: paymentMethodSchema,
  amount: positiveMoney,
  amountReceived: money.nullable().optional(),
  reference: optionalText(100),
});

export const cancelSaleSchema = z.object({
  saleId: uuid,
  approvalPin,
  reason: z.string().trim().min(3, { error: "Indiquez le motif de l'annulation" }).max(500),
});

export const refundSaleSchema = z.object({
  saleId: uuid,
  approvalPin,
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
