import { z } from "zod";
import { EXPENSE_PAYMENT_METHODS } from "@/lib/domain/constants";
import { money, optionalText, positiveMoney, requiredText, uuid, ymd } from "./common";

export const advanceSchema = z.object({
  employeeId: uuid,
  amount: positiveMoney,
  date: ymd,
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
  /** Espèces sorties de la caisse ouverte. */
  paidFromRegister: z.boolean().default(false),
  note: optionalText(200),
});
export type AdvanceInput = z.input<typeof advanceSchema>;

export const payEmployeeSchema = z
  .object({
    employeeId: uuid,
    from: ymd,
    to: ymd,
    /** Fixe du mois (modifiable : mois incomplet, prime…). */
    fixedAmount: money.default(0),
    paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
    paidFromRegister: z.boolean().default(false),
    note: optionalText(200),
  })
  .refine((v) => v.from <= v.to, { error: "La date de fin doit suivre la date de début", path: ["to"] });
export type PayEmployeeInput = z.input<typeof payEmployeeSchema>;

export const cancelAdvanceSchema = z.object({ id: uuid, reason: requiredText("Motif", 200) });
