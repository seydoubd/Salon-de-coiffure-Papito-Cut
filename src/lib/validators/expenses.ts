import { z } from "zod";
import { EXPENSE_PAYMENT_METHODS } from "@/lib/domain/constants";
import { optionalText, positiveMoney, uuid, ymd } from "./common";

export const expenseSchema = z.object({
  categoryId: uuid,
  amount: positiveMoney,
  date: ymd,
  description: optionalText(500),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
  paidFromRegister: z.boolean().default(false),
});
export type ExpenseInput = z.input<typeof expenseSchema>;

export const payCommissionsSchema = z.object({
  employeeId: uuid,
  from: ymd,
  to: ymd,
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
});

export const ATTACHMENT_MAX_BYTES = 3 * 1024 * 1024;
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
