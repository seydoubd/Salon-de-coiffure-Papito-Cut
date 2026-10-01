"use server";
import { can } from "@/lib/domain/permissions";
import type { EmployeeInput } from "@/lib/validators/employees";
import { saveEmployee } from "@/server/services/catalog";
import type { AdvanceInput, PayEmployeeInput } from "@/lib/validators/payroll";
import { cancelAdvance, giveAdvance, payEmployee } from "@/server/services/payroll";
import { runAction } from "./run";

export async function saveEmployeeAction(input: EmployeeInput, id?: string) {
  return runAction("employees.manage", async (ctx) => {
    const e = await saveEmployee(ctx, input, id, can(ctx.role, "employees.compensation"));
    return { id: e.id };
  });
}

export async function giveAdvanceAction(input: AdvanceInput) {
  return runAction("commissions.pay", async (ctx) => {
    await giveAdvance(ctx, input);
    return null;
  });
}

export async function cancelAdvanceAction(input: { id: string; reason: string }) {
  return runAction("commissions.pay", async (ctx) => {
    await cancelAdvance(ctx, input);
    return null;
  });
}

export async function payEmployeeAction(input: PayEmployeeInput) {
  return runAction("commissions.pay", async (ctx) => {
    const p = await payEmployee(ctx, input);
    return { id: p.id, net: p.netAmount };
  });
}
