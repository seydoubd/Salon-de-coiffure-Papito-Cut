import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { db } from "@/server/db";
import { salons, sessions, users } from "@/server/db/schema";
import {
  generateSessionToken,
  hashToken,
  SESSION_COOKIE,
  SESSION_RENEW_THRESHOLD_DAYS,
  SESSION_TTL_DAYS,
} from "./tokens";
import type { Role } from "@/lib/domain/constants";

const DAY = 24 * 60 * 60 * 1000;

export type SessionUser = {
  id: string;
  salonId: string;
  email: string;
  fullName: string;
  role: Role;
  employeeId: string | null;
};

export type SessionSalon = {
  id: string;
  name: string;
  currency: string;
  timezone: string;
};

export type AuthContext = { user: SessionUser; salon: SessionSalon };

export async function createSession(userId: string): Promise<void> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * DAY);
  const userAgent = (await headers()).get("user-agent")?.slice(0, 250) ?? null;
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt, userAgent });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  await setSessionCookie(token, expiresAt);
}

async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

/** Session courante validée en base (mise en cache pour la durée de la requête). */
export const getAuth = cache(async (): Promise<AuthContext | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const sessionId = hashToken(token);
  const [row] = await db
    .select({
      session: sessions,
      user: {
        id: users.id,
        salonId: users.salonId,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        employeeId: users.employeeId,
        isActive: users.isActive,
      },
      salon: { id: salons.id, name: salons.name, currency: salons.currency, timezone: salons.timezone },
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(salons, eq(salons.id, users.salonId))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || !row.user.isActive) return null;

  // Prolongation glissante de la session.
  if (row.session.expiresAt.getTime() - Date.now() < SESSION_RENEW_THRESHOLD_DAYS * DAY) {
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * DAY);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, sessionId));
    try {
      await setSessionCookie(token, expiresAt);
    } catch {
      // Les cookies ne sont modifiables que dans une Server Action / Route Handler.
    }
  }

  const { isActive: _ignored, ...user } = row.user;
  void _ignored;
  return { user, salon: row.salon };
});

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
  store.delete(SESSION_COOKIE);
}

export async function destroyAllUserSessions(userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}
