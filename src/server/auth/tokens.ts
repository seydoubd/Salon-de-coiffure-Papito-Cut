import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "salon_session";
export const SESSION_TTL_DAYS = 30;
/** Une session est prolongée lorsqu'il lui reste moins de 15 jours. */
export const SESSION_RENEW_THRESHOLD_DAYS = 15;

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
