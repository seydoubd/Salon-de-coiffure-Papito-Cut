"use server";
import type { ServiceInput } from "@/lib/validators/services";
import { archiveService, deleteCategory, saveCategory, saveService } from "@/server/services/catalog";
import { runAction } from "./run";

export async function saveServiceAction(input: ServiceInput, id?: string) {
  return runAction("services.manage", async (ctx) => {
    const s = await saveService(ctx, input, id);
    return { id: s.id };
  });
}

export async function archiveServiceAction(id: string) {
  return runAction("services.manage", async (ctx) => {
    await archiveService(ctx, id);
    return null;
  });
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
