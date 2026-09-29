import "server-only";
import { redirect } from "next/navigation";
import { can, canAny, type Permission } from "@/lib/domain/permissions";
import { getAuth, type AuthContext } from "./session";

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly code: "UNAUTHENTICATED" | "FORBIDDEN",
  ) {
    super(message);
  }
}

/** Pour les pages : redirige vers la connexion si nécessaire. */
export async function requirePageAuth(permissions?: Permission[]): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (permissions && !canAny(auth.user.role, permissions)) redirect("/?refus=1");
  return auth;
}

/** Pour les actions et API : lève une erreur explicite. */
export async function requireAuth(permission?: Permission): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) throw new AuthError("Session expirée, veuillez vous reconnecter.", "UNAUTHENTICATED");
  if (permission && !can(auth.user.role, permission)) {
    throw new AuthError("Vous n'avez pas l'autorisation d'effectuer cette action.", "FORBIDDEN");
  }
  return auth;
}
