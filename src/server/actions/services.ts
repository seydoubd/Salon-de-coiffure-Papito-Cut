"use server";
import type { ServiceInput } from "@/lib/validators/services";
import { deleteCategory, deleteService, saveCategory, saveService } from "@/server/services/catalog";
import { runAction } from "./run";

export async function saveServiceAction(input: ServiceInput, id?: string) {
  return runAction("services.manage", async (ctx) => {
    const s = await saveService(ctx, input, id);
    return { id: s.id };
  });
}

export async function deleteServiceAction(id: string) {
  return runAction("services.manage", (ctx) => deleteService(ctx, id));
}

export async function saveCategoryAction(
  input: { name: string; color?: string; sortOrder: number; isActive: boolean },
  id?: string,
) {
  return runAction("services.manage", async (ctx) => {
    const c = await saveCategory(ctx, input, id);
    return { id: c.id };
  });
}

export async function deleteCategoryAction(id: string) {
  return runAction("services.manage", async (ctx) => {
    await deleteCategory(ctx, id);
    return null;
  });
}
