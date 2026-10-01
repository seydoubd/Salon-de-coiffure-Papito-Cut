"use server";
import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { verifyPassword } from "@/server/auth/password";
import { createSession, destroySession } from "@/server/auth/session";
import { setupSalon } from "@/server/services/settings";
import { audit } from "@/server/services/audit";
import { loginSchema, setupSchema } from "@/lib/validators/settings";
import { toActionError, type ActionResult } from "./run";

// Empreinte factice pour garder un temps de réponse constant si l'identifiant est inconnu.
const DUMMY_HASH = "$2b$11$oJXEkkPnjEoipGQD7Ix0xe9Z3nyqzqeaUUSS93TXNr/9doUPYK0z2";

export async function loginAction(raw: { email: string; password: string }): Promise<ActionResult<null>> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return toActionError(parsed.error);
  const { email, password } = parsed.data;
  const [user] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) return { ok: false, error: "Identifiant ou mot de passe incorrect." };
  if (!user.isActive) return { ok: false, error: "Ce compte est désactivé. Contactez le propriétaire du salon." };
  await createSession(user.id);
  await audit(
    {
      db,
      salonId: user.salonId,
      userId: user.id,
      userName: user.fullName,
      role: user.role,
      employeeId: user.employeeId,
      timezone: "UTC",
    },
    "auth.login",
    "user",
    user.id,
  );
  return { ok: true, data: null };
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function setupAction(raw: unknown): Promise<ActionResult<null>> {
  try {
    const input = setupSchema.parse(raw);
    const { owner } = await db.transaction((tx) => setupSalon(tx, input));
    await createSession(owner.id);
    return { ok: true, data: null };
  } catch (err) {
    return toActionError(err);
  }
}
