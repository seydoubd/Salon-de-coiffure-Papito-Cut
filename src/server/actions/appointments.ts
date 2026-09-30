"use server";
import { can } from "@/lib/domain/permissions";
import type { AppointmentStatus } from "@/lib/domain/constants";
import type { AppointmentInput } from "@/lib/validators/appointments";
import { saveAppointment, setAppointmentStatus } from "@/server/services/appointments";
import { requireAuth } from "@/server/auth/guard";
import { runAction } from "./run";

export async function saveAppointmentAction(input: AppointmentInput, id?: string) {
  return runAction("appointments.manage", async (ctx) => {
    const row = await saveAppointment(ctx, input, id);
    return { id: row.id };
  });
}

export async function setAppointmentStatusAction(id: string, status: AppointmentStatus) {
  const auth = await requireAuth().catch(() => null);
  const manage = auth ? can(auth.user.role, "appointments.manage") : false;
  return runAction(manage ? "appointments.manage" : "appointments.updateOwnStatus", async (ctx) => {
    await setAppointmentStatus(ctx, { id, status }, !manage);
    return null;
  });
}
