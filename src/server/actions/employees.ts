"use server";
import { can } from "@/lib/domain/permissions";
import type { EmployeeInput } from "@/lib/validators/employees";
import { saveEmployee } from "@/server/services/catalog";
import { payCommissions } from "@/server/services/expenses";
import { runAction } from "./run";

export async function saveEmployeeAction(input: EmployeeInput, id?: string) {
  return runAction("employees.manage", async (ctx) => {
    const e = await saveEmployee(ctx, input, id, can(ctx.role, "employees.compensation"));
    return { id: e.id };
  });
}

export async function payCommissionsAction(input: {
  employeeId: string;
  from: string;
  to: string;
  paymentMethod: "CASH" | "WAVE" | "ORANGE_MONEY" | "CARD" | "BANK_TRANSFER";
}) {
  return runAction("commissions.pay", (ctx) => payCommissions(ctx, input));
}
