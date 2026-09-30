import { z } from "zod";
import { optionalText, uuid } from "./common";

export const createTicketSchema = z.object({
  customerName: optionalText(80),
  customerId: uuid.nullable().optional(),
  serviceId: uuid.nullable().optional(),
  preferredEmployeeId: uuid.nullable().optional(),
});
export type CreateTicketInput = z.input<typeof createTicketSchema>;
