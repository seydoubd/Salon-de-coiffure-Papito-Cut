import "server-only";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { CartError } from "@/lib/domain/cart";
import { PaymentError } from "@/lib/domain/payments";
import type { Permission } from "@/lib/domain/permissions";
import { db } from "@/server/db";
import { AuthError, requireAuth } from "@/server/auth/guard";
import type { AuthContext } from "@/server/auth/session";
import { DomainError, type ServiceContext } from "@/server/services/context";

export type ActionResult<T = null> =
  { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export function toServiceContext(auth: AuthContext, executor: ServiceContext["db"] = db): ServiceContext {
  return {
    db: executor,
    salonId: auth.salon.id,
    userId: auth.user.id,
    userName: auth.user.fullName,
    role: auth.user.role,
    employeeId: auth.user.employeeId,
    timezone: auth.salon.timezone,
  };
}

/**
 * Exécute une Server Action de façon uniforme : authentification, permission,
 * transaction, erreurs métier lisibles, revalidation des pages.
 */
export async function runAction<T>(
  permission: Permission | null,
  handler: (ctx: ServiceContext, auth: AuthContext) => Promise<T>,
  opts: { revalidate?: string[]; transaction?: boolean } = {},
): Promise<ActionResult<T>> {
  try {
    const auth = await requireAuth(permission ?? undefined);
    const data =
      opts.transaction === false
        ? await handler(toServiceContext(auth), auth)
        : await db.transaction((tx) => handler(toServiceContext(auth, tx), auth));
    for (const path of opts.revalidate ?? ["/"]) revalidatePath(path, "layout");
    return { ok: true, data };
  } catch (err) {
    return toActionError(err);
  }
}

export function toActionError(err: unknown): { ok: false; error: string; fieldErrors?: Record<string, string> } {
  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join(".");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: err.issues[0]?.message ?? "Données invalides", fieldErrors };
  }
  if (
    err instanceof DomainError ||
    err instanceof CartError ||
    err instanceof PaymentError ||
    err instanceof AuthError
  ) {
    return { ok: false, error: err.message };
  }
  console.error("[action]", err);
  return { ok: false, error: "Une erreur inattendue est survenue. Réessayez." };
}
