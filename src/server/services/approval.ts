import { and, count, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { APPROVER_ROLES, needsApproval } from "@/lib/domain/permissions";
import { pinSchema } from "@/lib/validators/sales";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { db as rootDb } from "@/server/db";
import { auditLogs, users } from "@/server/db/schema";
import { audit } from "./audit";
import { DomainError, type ServiceContext } from "./context";

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

export type Approver = { id: string; name: string; self: boolean };

/** Retrouve le responsable dont c'est le code PIN. Les erreurs sont comptées pour bloquer les essais au hasard. */
export async function verifyPin(ctx: ServiceContext, pin: string): Promise<Approver> {
  const since = new Date(Date.now() - LOCK_MINUTES * 60 * 1000);
  const [{ failures }] = await rootDb
    .select({ failures: count() })
    .from(auditLogs)
    .where(
      and(eq(auditLogs.salonId, ctx.salonId), eq(auditLogs.action, "pin.failed"), gte(auditLogs.createdAt, since)),
    );
  if (failures >= MAX_FAILURES) {
    throw new DomainError(`Trop de codes faux. Réessayez dans ${LOCK_MINUTES} minutes.`);
  }
  if (pinSchema.safeParse(pin).success) {
    const approvers = await ctx.db
      .select({ id: users.id, fullName: users.fullName, pinHash: users.pinHash })
      .from(users)
      .where(
        and(
          eq(users.salonId, ctx.salonId),
          eq(users.isActive, true),
          inArray(users.role, [...APPROVER_ROLES]),
          isNotNull(users.pinHash),
        ),
      );
    for (const a of approvers) {
      if (await verifyPassword(pin, a.pinHash!)) return { id: a.id, name: a.fullName, self: a.id === ctx.userId };
    }
  }
  // Hors transaction : l'essai raté reste compté même si l'opération est annulée.
  await rootDb.insert(auditLogs).values({
    salonId: ctx.salonId,
    userId: ctx.userId,
    userName: ctx.userName,
    action: "pin.failed",
    entityType: "user",
    entityId: ctx.userId,
  });
  throw new DomainError("Code PIN incorrect.");
}

/** Validation d'une opération sensible : le responsable connecté, sinon le code PIN d'un responsable. */
export async function requireApproval(ctx: ServiceContext, pin: string | null | undefined, what: string) {
  if (!needsApproval(ctx.role)) return { id: ctx.userId, name: ctx.userName, self: true } satisfies Approver;
  if (!pin) throw new DomainError(`Code PIN du gérant requis pour ${what}.`);
  return verifyPin(ctx, pin);
}

/** Le propriétaire définit (ou retire) le code PIN d'un responsable. Deux responsables n'ont jamais le même code. */
export async function setUserPin(ctx: ServiceContext, userId: string, pin: string | null) {
  const [user] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.salonId, ctx.salonId)));
  if (!user) throw new DomainError("Utilisateur introuvable.");
  if (!APPROVER_ROLES.includes(user.role))
    throw new DomainError("Seuls le propriétaire et les gérants ont un code PIN.");
  if (pin !== null) {
    pinSchema.parse(pin);
    const others = await ctx.db
      .select({ id: users.id, pinHash: users.pinHash })
      .from(users)
      .where(and(eq(users.salonId, ctx.salonId), isNotNull(users.pinHash)));
    for (const o of others) {
      if (o.id !== userId && (await verifyPassword(pin, o.pinHash!))) {
        throw new DomainError("Ce code est déjà pris par un autre responsable : choisissez-en un autre.");
      }
    }
  }
  await ctx.db
    .update(users)
    .set({ pinHash: pin === null ? null : await hashPassword(pin) })
    .where(eq(users.id, userId));
  await audit(ctx, pin === null ? "pin.remove" : "pin.set", "user", userId, { name: user.fullName });
}
