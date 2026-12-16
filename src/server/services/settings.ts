import { and, count, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { CATEGORY_COLORS } from "@/lib/domain/category-colors";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_PRODUCT_CATEGORIES,
  DEFAULT_SERVICE_CATEGORIES,
} from "@/lib/domain/constants";
import type { Executor } from "@/server/db";
import {
  employees,
  expenseCategories,
  productCategories,
  salons,
  serviceCategories,
  sessions,
  users,
  type OpeningHours,
} from "@/server/db/schema";
import {
  resetPasswordSchema,
  salonSettingsSchema,
  setupSchema,
  userCreateSchema,
  userUpdateSchema,
} from "@/lib/validators/settings";
import { hashPassword } from "@/server/auth/password";
import { audit } from "./audit";
import { storeFile } from "./expenses";
import { DomainError, type ServiceContext } from "./context";

export const DEFAULT_OPENING_HOURS: OpeningHours = {
  mon: { open: "09:00", close: "20:00", closed: false },
  tue: { open: "09:00", close: "20:00", closed: false },
  wed: { open: "09:00", close: "20:00", closed: false },
  thu: { open: "09:00", close: "20:00", closed: false },
  fri: { open: "09:00", close: "20:00", closed: false },
  sat: { open: "09:00", close: "21:00", closed: false },
  sun: { open: "10:00", close: "18:00", closed: true },
};

export async function isSetupOpen(db: Executor): Promise<boolean> {
  const [{ value }] = await db.select({ value: count() }).from(salons);
  return value === 0;
}

/** Création du salon et du compte propriétaire (premier lancement). */
export async function setupSalon(db: Executor, raw: z.input<typeof setupSchema>) {
  const input = setupSchema.parse(raw);
  if (!(await isSetupOpen(db))) throw new DomainError("Le salon est déjà configuré. Connectez-vous.");
  const [salon] = await db
    .insert(salons)
    .values({
      name: input.salonName,
      phone: input.salonPhone,
      address: input.salonAddress,
      openingHours: DEFAULT_OPENING_HOURS,
    })
    .returning();
  await db.insert(serviceCategories).values(
    DEFAULT_SERVICE_CATEGORIES.map((name, i) => ({
      salonId: salon.id,
      name,
      sortOrder: i,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length].hex,
    })),
  );
  await db
    .insert(expenseCategories)
    .values(
      DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({ salonId: salon.id, name: c.name, code: c.code, sortOrder: i })),
    );
  await db
    .insert(productCategories)
    .values(
      DEFAULT_PRODUCT_CATEGORIES.map((c, i) => ({ salonId: salon.id, name: c.name, color: c.color, sortOrder: i })),
    );
  const [owner] = await db
    .insert(users)
    .values({
      salonId: salon.id,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      fullName: input.fullName,
      role: "OWNER",
    })
    .returning();
  await audit(
    {
      db,
      salonId: salon.id,
      userId: owner.id,
      userName: owner.fullName,
      role: "OWNER",
      employeeId: null,
      timezone: salon.timezone,
    },
    "salon.setup",
    "salon",
    salon.id,
  );
  return { salon, owner };
}

export async function updateSalonSettings(
  ctx: ServiceContext,
  raw: z.input<typeof salonSettingsSchema>,
  logoFileId?: string | null,
) {
  const input = salonSettingsSchema.parse(raw);
  await ctx.db
    .update(salons)
    .set({
      name: input.name,
      address: input.address,
      phone: input.phone,
      email: input.email,
      currency: input.currency,
      timezone: input.timezone,
      openingHours: input.openingHours,
      // Fusion : les réglages gérés ailleurs (fidélité) sont conservés.
      settings: sql`${salons.settings} || ${JSON.stringify({
        receiptFooter: input.receiptFooter,
        receiptWidth: input.receiptWidth,
        homeTravelFee: input.homeTravelFee,
        varianceNoteRequiredFor: input.varianceNoteRequiredFor,
      })}::jsonb`,
      ...(logoFileId !== undefined ? { logoFileId } : {}),
    })
    .where(eq(salons.id, ctx.salonId));
  await audit(ctx, "salon.update", "salon", ctx.salonId);
}

async function assertEmployeeLink(ctx: ServiceContext, role: string, employeeId: string | null) {
  if (role === "STYLIST" && !employeeId) {
    throw new DomainError("Un compte coiffeur doit être lié à une fiche employé.");
  }
  if (employeeId) {
    const [e] = await ctx.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.id, employeeId), eq(employees.salonId, ctx.salonId)));
    if (!e) throw new DomainError("Employé introuvable.");
  }
}

export async function createUser(ctx: ServiceContext, raw: z.input<typeof userCreateSchema>) {
  const input = userCreateSchema.parse(raw);
  await assertEmployeeLink(ctx, input.role, input.employeeId);
  const [exists] = await ctx.db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${input.email}`);
  if (exists) throw new DomainError("Cet identifiant est déjà utilisé.");
  const [row] = await ctx.db
    .insert(users)
    .values({
      salonId: ctx.salonId,
      email: input.email,
      fullName: input.fullName,
      role: input.role,
      employeeId: input.employeeId,
      passwordHash: await hashPassword(input.password),
    })
    .returning({ id: users.id });
  await audit(ctx, "user.create", "user", row.id, { email: input.email, role: input.role });
  return row;
}

export async function updateUser(ctx: ServiceContext, raw: z.input<typeof userUpdateSchema>) {
  const input = userUpdateSchema.parse(raw);
  await assertEmployeeLink(ctx, input.role, input.employeeId);
  const [before] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.id, input.id), eq(users.salonId, ctx.salonId)));
  if (!before) throw new DomainError("Utilisateur introuvable.");
  if (before.id === ctx.userId && (input.role !== "OWNER" || !input.isActive)) {
    throw new DomainError("Vous ne pouvez pas retirer vos propres droits de propriétaire.");
  }
  if (before.role === "OWNER" && (input.role !== "OWNER" || !input.isActive)) {
    const [{ value }] = await ctx.db
      .select({ value: count() })
      .from(users)
      .where(
        and(eq(users.salonId, ctx.salonId), eq(users.role, "OWNER"), eq(users.isActive, true), ne(users.id, before.id)),
      );
    if (value === 0) throw new DomainError("Le salon doit conserver au moins un propriétaire actif.");
  }
  await ctx.db
    .update(users)
    .set({ fullName: input.fullName, role: input.role, employeeId: input.employeeId, isActive: input.isActive })
    .where(eq(users.id, before.id));
  if (!input.isActive || input.role !== before.role) {
    await ctx.db.delete(sessions).where(eq(sessions.userId, before.id));
  }
  await audit(ctx, "user.update", "user", before.id, {
    role: { from: before.role, to: input.role },
    isActive: input.isActive,
  });
}

export async function resetUserPassword(ctx: ServiceContext, raw: z.input<typeof resetPasswordSchema>) {
  const input = resetPasswordSchema.parse(raw);
  const [row] = await ctx.db
    .update(users)
    .set({ passwordHash: await hashPassword(input.password) })
    .where(and(eq(users.id, input.id), eq(users.salonId, ctx.salonId)))
    .returning({ id: users.id });
  if (!row) throw new DomainError("Utilisateur introuvable.");
  if (row.id !== ctx.userId) await ctx.db.delete(sessions).where(eq(sessions.userId, row.id));
  await audit(ctx, "user.password_reset", "user", row.id);
}

/** Remplace (ou retire, avec null) le logo imprimé sur les tickets. */
export async function setSalonLogo(
  ctx: ServiceContext,
  file: { filename: string; mimeType: string; data: Buffer } | null,
) {
  if (file && !["image/png", "image/jpeg", "image/webp"].includes(file.mimeType)) {
    throw new DomainError("Le logo doit être une image PNG, JPG ou WebP.");
  }
  const logoFileId = file ? await storeFile(ctx, file) : null;
  await ctx.db.update(salons).set({ logoFileId }).where(eq(salons.id, ctx.salonId));
  await audit(ctx, "salon.update", "salon", ctx.salonId, { logo: logoFileId ? "remplacé" : "retiré" });
  return { id: logoFileId };
}
