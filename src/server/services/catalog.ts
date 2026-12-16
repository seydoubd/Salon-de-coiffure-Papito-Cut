import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { percentToBps } from "@/lib/domain/money";
import {
  appointments,
  cardPlans,
  customerCards,
  customers,
  employees,
  queueTickets,
  saleItems,
  serviceCategories,
  services,
} from "@/server/db/schema";
import { customerSchema } from "@/lib/validators/customers";
import { employeeSchema } from "@/lib/validators/employees";
import { nextCategoryColor } from "@/lib/domain/category-colors";
import { categorySchema, serviceSchema } from "@/lib/validators/services";
import { audit } from "./audit";
import { DomainError, type ServiceContext } from "./context";

/* ───────────── Clients ───────────── */

export async function saveCustomer(ctx: ServiceContext, raw: z.input<typeof customerSchema>, id?: string) {
  const input = customerSchema.parse(raw);
  if (input.phone) {
    const [dup] = await ctx.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.salonId, ctx.salonId), eq(customers.phone, input.phone), isNull(customers.deletedAt)));
    if (dup && dup.id !== id) throw new DomainError("Un client avec ce numéro existe déjà.");
  }
  if (id) {
    const [row] = await ctx.db
      .update(customers)
      .set(input)
      .where(and(eq(customers.id, id), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)))
      .returning();
    if (!row) throw new DomainError("Client introuvable.");
    await audit(ctx, "customer.update", "customer", id);
    return row;
  }
  const [row] = await ctx.db
    .insert(customers)
    .values({ ...input, salonId: ctx.salonId })
    .returning();
  await audit(ctx, "customer.create", "customer", row.id);
  return row;
}

/** Suppression logique : l'historique des ventes est conservé. */
export async function deleteCustomer(ctx: ServiceContext, id: string) {
  const [row] = await ctx.db
    .update(customers)
    .set({ deletedAt: new Date() })
    .where(and(eq(customers.id, id), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)))
    .returning({ id: customers.id });
  if (!row) throw new DomainError("Client introuvable.");
  await audit(ctx, "customer.delete", "customer", id);
}

/* ───────────── Employés ───────────── */

export async function saveEmployee(
  ctx: ServiceContext,
  raw: z.input<typeof employeeSchema>,
  id: string | undefined,
  canEditCompensation: boolean,
) {
  const input = employeeSchema.parse(raw);
  const base = {
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    jobTitle: input.jobTitle,
    status: input.status,
    hireDate: input.hireDate,
    color: input.color,
  };
  const compensation = {
    compensationType: input.compensationType,
    fixedSalary: input.compensationType === "COMMISSION" ? 0 : input.fixedSalary,
    commissionRate: input.compensationType === "FIXED" ? 0 : percentToBps(input.commissionPercent),
  };
  if (id) {
    const [before] = await ctx.db
      .select()
      .from(employees)
      .where(and(eq(employees.id, id), eq(employees.salonId, ctx.salonId), isNull(employees.deletedAt)));
    if (!before) throw new DomainError("Employé introuvable.");
    const [row] = await ctx.db
      .update(employees)
      .set(canEditCompensation ? { ...base, ...compensation } : base)
      .where(eq(employees.id, id))
      .returning();
    await audit(
      ctx,
      "employee.update",
      "employee",
      id,
      canEditCompensation ? { before: pickComp(before), after: compensation } : undefined,
    );
    return row;
  }
  const [row] = await ctx.db
    .insert(employees)
    .values({
      ...base,
      ...(canEditCompensation
        ? compensation
        : { compensationType: "FIXED" as const, fixedSalary: 0, commissionRate: 0 }),
      salonId: ctx.salonId,
    })
    .returning();
  await audit(ctx, "employee.create", "employee", row.id);
  return row;
}

function pickComp(e: { compensationType: string; fixedSalary: number; commissionRate: number }) {
  return { compensationType: e.compensationType, fixedSalary: e.fixedSalary, commissionRate: e.commissionRate };
}

/* ───────────── Prestations ───────────── */

export async function saveService(ctx: ServiceContext, raw: z.input<typeof serviceSchema>, id?: string) {
  const input = serviceSchema.parse(raw);
  if (input.categoryId) {
    const [cat] = await ctx.db
      .select({ id: serviceCategories.id })
      .from(serviceCategories)
      .where(and(eq(serviceCategories.id, input.categoryId), eq(serviceCategories.salonId, ctx.salonId)));
    if (!cat) throw new DomainError("Catégorie introuvable.");
  }
  const values = {
    name: input.name,
    categoryId: input.categoryId,
    price: input.price,
    durationMinutes: input.durationMinutes,
    commissionRate: input.commissionPercent === null ? null : percentToBps(input.commissionPercent),
    description: input.description,
    isActive: input.isActive,
    grantsStamp: input.grantsStamp,
  };
  if (id) {
    const [before] = await ctx.db
      .select()
      .from(services)
      .where(and(eq(services.id, id), eq(services.salonId, ctx.salonId), isNull(services.deletedAt)));
    if (!before) throw new DomainError("Prestation introuvable.");
    // Les ventes passées gardent leur prix : il est figé dans chaque ligne de vente.
    const [row] = await ctx.db.update(services).set(values).where(eq(services.id, id)).returning();
    if (before.price !== values.price) {
      await audit(ctx, "service.price_change", "service", id, { name: row.name, from: before.price, to: values.price });
    } else {
      await audit(ctx, "service.update", "service", id, { name: row.name });
    }
    return row;
  }
  const [row] = await ctx.db
    .insert(services)
    .values({ ...values, salonId: ctx.salonId })
    .returning();
  await audit(ctx, "service.create", "service", row.id, { name: row.name, price: row.price });
  return row;
}

/**
 * Supprime une prestation. Jamais utilisée (ventes, rendez-vous, file d'attente, forfaits) :
 * elle est effacée pour de bon. Sinon elle disparaît de l'application, mais les ventes passées,
 * reçus, commissions et rapports gardent son nom et son prix.
 */
export async function deleteService(ctx: ServiceContext, id: string) {
  const [row] = await ctx.db
    .select()
    .from(services)
    .where(and(eq(services.id, id), eq(services.salonId, ctx.salonId), isNull(services.deletedAt)))
    .for("update");
  if (!row) throw new DomainError("Prestation introuvable.");
  const inArray = (col: typeof cardPlans.serviceIds | typeof customerCards.serviceIds) =>
    sql`${id}::uuid = any(${col})`;
  const [used] = await ctx.db.execute<{ used: boolean }>(sql`select (
    exists (select 1 from ${saleItems} where ${saleItems.serviceId} = ${id})
    or exists (select 1 from ${appointments} where ${appointments.serviceId} = ${id})
    or exists (select 1 from ${queueTickets} where ${queueTickets.serviceId} = ${id})
    or exists (select 1 from ${cardPlans} where ${inArray(cardPlans.serviceIds)})
    or exists (select 1 from ${customerCards} where ${inArray(customerCards.serviceIds)})
  ) as used`);
  const permanent = !used?.used;
  if (permanent) {
    await ctx.db.delete(services).where(eq(services.id, id));
  } else {
    await ctx.db.update(services).set({ deletedAt: new Date(), isActive: false }).where(eq(services.id, id));
  }
  await audit(ctx, "service.delete", "service", id, { name: row.name, price: row.price, permanent });
  return { permanent };
}

export async function saveCategory(ctx: ServiceContext, raw: z.input<typeof categorySchema>, id?: string) {
  const input = categorySchema.parse(raw);
  if (id) {
    const [row] = await ctx.db
      .update(serviceCategories)
      .set(input)
      .where(and(eq(serviceCategories.id, id), eq(serviceCategories.salonId, ctx.salonId)))
      .returning();
    if (!row) throw new DomainError("Catégorie introuvable.");
    return row;
  }
  // Nouvelle catégorie sans couleur choisie : première couleur libre de la palette.
  const color =
    input.color ??
    nextCategoryColor(
      (
        await ctx.db
          .select({ color: serviceCategories.color })
          .from(serviceCategories)
          .where(eq(serviceCategories.salonId, ctx.salonId))
      ).map((c) => c.color),
    );
  const [row] = await ctx.db
    .insert(serviceCategories)
    .values({ ...input, color, salonId: ctx.salonId })
    .returning();
  return row;
}

export async function deleteCategory(ctx: ServiceContext, id: string) {
  const [used] = await ctx.db
    .select({ id: services.id })
    .from(services)
    .where(and(eq(services.categoryId, id), isNull(services.deletedAt)))
    .limit(1);
  if (used)
    throw new DomainError("Cette catégorie contient des prestations : déplacez-les ou désactivez la catégorie.");
  await ctx.db
    .delete(serviceCategories)
    .where(and(eq(serviceCategories.id, id), eq(serviceCategories.salonId, ctx.salonId)));
}
