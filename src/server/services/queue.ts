import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { toYmd } from "@/lib/domain/dates";
import type { QueueStatus } from "@/lib/domain/constants";
import { createTicketSchema, type CreateTicketInput } from "@/lib/validators/queue";
import { counters, employees, queueTickets, services } from "@/server/db/schema";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";

/** Jour de la file d'attente dans le fuseau du salon. */
export function queueDay(ctx: Pick<ServiceContext, "timezone">, at: Date = new Date()) {
  return toYmd(at, ctx.timezone);
}

/** Nouveau ticket : numéro suivant du jour (repart à 1 chaque jour). */
export async function createTicket(ctx: ServiceContext, raw: CreateTicketInput, opts: EffectiveAt = {}) {
  const input = createTicketSchema.parse(raw);
  const at = opts.at ?? new Date();
  const day = queueDay(ctx, at);
  if (input.serviceId) {
    const [s] = await ctx.db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.id, input.serviceId), eq(services.salonId, ctx.salonId), isNull(services.deletedAt)));
    if (!s) throw new DomainError("Prestation introuvable.");
  }
  if (input.preferredEmployeeId) await assertEmployee(ctx, input.preferredEmployeeId);
  const [counter] = await ctx.db
    .insert(counters)
    .values({ salonId: ctx.salonId, key: `queue:${day}`, value: 1 })
    .onConflictDoUpdate({ target: [counters.salonId, counters.key], set: { value: sql`${counters.value} + 1` } })
    .returning({ value: counters.value });
  const [row] = await ctx.db
    .insert(queueTickets)
    .values({
      salonId: ctx.salonId,
      day,
      number: counter.value,
      customerName: input.customerName ?? null,
      customerId: input.customerId ?? null,
      serviceId: input.serviceId ?? null,
      preferredEmployeeId: input.preferredEmployeeId ?? null,
      createdById: ctx.userId,
      createdAt: at,
      updatedAt: at,
    })
    .returning();
  return row;
}

/** Le coiffeur appelle le prochain client : son client demandé en priorité, sinon le premier sans préférence. */
export async function callNext(ctx: ServiceContext, employeeId: string, opts: EffectiveAt = {}) {
  await assertEmployee(ctx, employeeId);
  const day = queueDay(ctx, opts.at);
  const [next] = await ctx.db
    .select()
    .from(queueTickets)
    .where(
      and(
        eq(queueTickets.salonId, ctx.salonId),
        eq(queueTickets.day, day),
        eq(queueTickets.status, "WAITING"),
        or(isNull(queueTickets.preferredEmployeeId), eq(queueTickets.preferredEmployeeId, employeeId)),
      ),
    )
    .orderBy(
      sql`case when ${queueTickets.preferredEmployeeId} = ${employeeId} then 0 else 1 end`,
      asc(queueTickets.number),
    )
    .limit(1)
    .for("update", { skipLocked: true });
  if (!next) throw new DomainError("Personne n'attend pour ce coiffeur.");
  return start(ctx, next.id, employeeId, opts);
}

/** Prise en charge d'un ticket précis par un coiffeur. */
export async function startTicket(ctx: ServiceContext, id: string, employeeId: string, opts: EffectiveAt = {}) {
  await assertEmployee(ctx, employeeId);
  const ticket = await getTicket(ctx, id);
  if (ticket.status !== "WAITING") throw new DomainError("Ce ticket n'est plus en attente.");
  return start(ctx, id, employeeId, opts);
}

async function start(ctx: ServiceContext, id: string, employeeId: string, opts: EffectiveAt) {
  const at = opts.at ?? new Date();
  const [row] = await ctx.db
    .update(queueTickets)
    .set({ status: "IN_PROGRESS", employeeId, calledAt: at, updatedAt: at })
    .where(and(eq(queueTickets.id, id), eq(queueTickets.salonId, ctx.salonId)))
    .returning();
  return row;
}

/** Terminé, parti, ou remis en attente. */
export async function setTicketStatus(
  ctx: ServiceContext,
  id: string,
  status: Exclude<QueueStatus, "IN_PROGRESS">,
  opts: EffectiveAt = {},
) {
  const ticket = await getTicket(ctx, id);
  if (ticket.saleId) throw new DomainError("Ce ticket est déjà encaissé.");
  const at = opts.at ?? new Date();
  const [row] = await ctx.db
    .update(queueTickets)
    .set({
      status,
      finishedAt: status === "WAITING" ? null : at,
      ...(status === "WAITING" ? { employeeId: null, calledAt: null } : {}),
      updatedAt: at,
    })
    .where(eq(queueTickets.id, ticket.id))
    .returning();
  return row;
}

/** Appelé à l'encaissement : le ticket est terminé et relié à la vente. */
export async function completeTicketWithSale(ctx: ServiceContext, id: string, saleId: string, at: Date) {
  await ctx.db
    .update(queueTickets)
    .set({ status: "DONE", saleId, finishedAt: at, updatedAt: at })
    .where(and(eq(queueTickets.id, id), eq(queueTickets.salonId, ctx.salonId)));
}

export async function getTicket(ctx: Pick<ServiceContext, "db" | "salonId">, id: string) {
  const [row] = await ctx.db
    .select()
    .from(queueTickets)
    .where(and(eq(queueTickets.id, id), eq(queueTickets.salonId, ctx.salonId)));
  if (!row) throw new DomainError("Ticket introuvable.");
  return row;
}

async function assertEmployee(ctx: ServiceContext, employeeId: string) {
  const [e] = await ctx.db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.id, employeeId), eq(employees.salonId, ctx.salonId), isNull(employees.deletedAt)));
  if (!e) throw new DomainError("Coiffeur introuvable.");
}
