"use server";
import type { SalonSettingsInput } from "@/lib/validators/settings";
import { DomainError } from "@/server/services/context";
import { storeFile } from "@/server/services/expenses";
import { createUser, resetUserPassword, updateSalonSettings, updateUser } from "@/server/services/settings";
import { runAction } from "./run";

export async function updateSalonAction(input: SalonSettingsInput) {
  return runAction("settings.salon", async (ctx) => {
    await updateSalonSettings(ctx, input);
    return null;
  });
}

export async function uploadLogoAction(form: FormData) {
  return runAction("settings.salon", async (ctx) => {
    const file = form.get("logo");
    if (!(file instanceof File) || file.size === 0) throw new DomainError("Aucun fichier.");
    if (!file.type.startsWith("image/")) throw new DomainError("Le logo doit être une image.");
    const id = await storeFile(ctx, { filename: file.name, mimeType: file.type, data: Buffer.from(await file.arrayBuffer()) });
    const { salons } = await import("@/server/db/schema");
    const { eq } = await import("drizzle-orm");
    await ctx.db.update(salons).set({ logoFileId: id }).where(eq(salons.id, ctx.salonId));
    return { id };
  });
}

export async function createUserAction(input: {
  fullName: string;
  email: string;
  role: "OWNER" | "MANAGER" | "CASHIER" | "STYLIST";
  employeeId: string | null;
  password: string;
}) {
  return runAction("settings.users", async (ctx) => {
    await createUser(ctx, input);
    return null;
  });
}

export async function updateUserAction(input: {
  id: string;
  fullName: string;
  role: "OWNER" | "MANAGER" | "CASHIER" | "STYLIST";
  employeeId: string | null;
  isActive: boolean;
}) {
  return runAction("settings.users", async (ctx) => {
    await updateUser(ctx, input);
    return null;
  });
}

export async function resetPasswordAction(input: { id: string; password: string }) {
  return runAction("settings.users", async (ctx) => {
    await resetUserPassword(ctx, input);
    return null;
  });
}
