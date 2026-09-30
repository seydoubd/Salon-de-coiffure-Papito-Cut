import { z } from "zod";
import { money, optionalText, positiveMoney } from "./common";

export const openRegisterSchema = z.object({ openingFloat: money });

export const cashMovementSchema = z.object({
  type: z.enum(["IN", "OUT"]),
  amount: positiveMoney,
  description: z.string().trim().min(2, { error: "Indiquez un motif" }).max(200),
});

export const closeRegisterSchema = z.object({
  countedAmount: money,
  note: optionalText(500),
});
