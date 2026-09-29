"use server";
import type { CustomerInput } from "@/lib/validators/customers";
import { deleteCustomer, saveCustomer } from "@/server/services/catalog";
import { runAction } from "./run";

export async function saveCustomerAction(input: CustomerInput, id?: string) {
  return runAction("customers.manage", async (ctx) => {
    const c = await saveCustomer(ctx, input, id);
    return { id: c.id, firstName: c.firstName, lastName: c.lastName, phone: c.phone, lastVisitAt: c.lastVisitAt };
  });
}

export async function deleteCustomerAction(id: string) {
  return runAction("customers.manage", async (ctx) => {
    await deleteCustomer(ctx, id);
    return null;
  });
}
