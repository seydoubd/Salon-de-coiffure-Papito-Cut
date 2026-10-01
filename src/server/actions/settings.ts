"use server";
import type { SalonSettingsInput } from "@/lib/validators/settings";
import { setUserPin } from "@/server/services/approval";
import { DomainError } from "@/server/services/context";
import {
  createUser,
  resetUserPassword,
  setSalonLogo,
  updateSalonSettings,
  updateUser,
} from "@/server/services/settings";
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
    return setSalonLogo(ctx, { filename: file.name, mimeType: file.type, data: Buffer.from(await file.arrayBuffer()) });
  });
}

export async function removeLogoAction() {
  return runAction("settings.salon", async (ctx) => {
    await setSalonLogo(ctx, null);
    return null;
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

/** Code PIN d'un responsable (propriétaire ou gérant) ; `null` le retire. */
export async function setUserPinAction(input: { id: string; pin: string | null }) {
  return runAction("settings.users", async (ctx) => {
    await setUserPin(ctx, input.id, input.pin);
    return null;
  });
}
