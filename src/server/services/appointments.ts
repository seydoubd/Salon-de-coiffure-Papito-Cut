import { addMinutes } from "date-fns";
import { and, eq, isNull, lt, ne, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { appointments, customers, employees, services } from "@/server/db/schema";
import { appointmentSchema, appointmentStatusSchema } from "@/lib/validators/appointments";
import { DomainError, type ServiceContext } from "./context";

function toInstant(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, hh, mm, 0, tz).getTime());
}

export async function saveAppointment(ctx: ServiceContext, raw: z.input<typeof appointmentSchema>, id?: string) {
  const input = appointmentSchema.parse(raw);
  const startsAt = toInstant(input.date, input.time, ctx.timezone);
  const endsAt = addMinutes(startsAt, input.durationMinutes);

  const [[customer], [service], [employee]] = await Promise.all([
    ctx.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt))),
    ctx.db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.id, input.serviceId), eq(services.salonId, ctx.salonId))),
    ctx.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.id, input.employeeId), eq(employees.salonId, ctx.salonId))),
  ]);
  if (!customer) throw new DomainError("Client introuvable.");
  if (!service) throw new DomainError("Prestation introuvable.");
  if (!employee) throw new DomainError("Coiffeur introuvable.");

  // Pas de double réservation pour un même coiffeur.
  const [conflict] = await ctx.db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.salonId, ctx.salonId),
        eq(appointments.employeeId, input.employeeId),
        notInArray(appointments.status, ["CANCELLED", "NO_SHOW"]),
        lt(appointments.startsAt, endsAt),
        sql`${appointments.startsAt} + make_interval(mins => ${appointments.durationMinutes}) > ${startsAt.toISOString()}::timestamptz`,
        id ? ne(appointments.id, id) : undefined,
      ),
    )
    .limit(1);
  if (conflict) throw new DomainError("Ce coiffeur a déjà un rendez-vous sur ce créneau.");

  const values = {
    customerId: input.customerId,
    serviceId: input.serviceId,
    employeeId: input.employeeId,
    startsAt,
    durationMinutes: input.durationMinutes,
    status: input.status,
    notes: input.notes,
    atHome: input.atHome,
    address: input.atHome ? (input.address ?? null) : null,
  };
  if (id) {
    const [row] = await ctx.db
      .update(appointments)
      .set(values)
      .where(and(eq(appointments.id, id), eq(appointments.salonId, ctx.salonId)))
      .returning();
    if (!row) throw new DomainError("Rendez-vous introuvable.");
    return row;
  }
  const [row] = await ctx.db
    .insert(appointments)
    .values({ ...values, salonId: ctx.salonId, createdById: ctx.userId })
    .returning();
  return row;
}

export async function setAppointmentStatus(
  ctx: ServiceContext,
  raw: z.input<typeof appointmentStatusSchema>,
  onlyOwn: boolean,
) {
  const input = appointmentStatusSchema.parse(raw);
  const [row] = await ctx.db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, input.id), eq(appointments.salonId, ctx.salonId)));
  if (!row) throw new DomainError("Rendez-vous introuvable.");
  if (onlyOwn) {
    if (!ctx.employeeId || row.employeeId !== ctx.employeeId) {
      throw new DomainError("Vous ne pouvez modifier que vos propres rendez-vous.");
    }
    if (!["ARRIVED", "COMPLETED", "CONFIRMED"].includes(input.status)) {
      throw new DomainError("Action non autorisée.");
    }
  }
  if (row.saleId && input.status !== "COMPLETED") {
    throw new DomainError("Ce rendez-vous a déjà été encaissé.");
  }
  await ctx.db.update(appointments).set({ status: input.status }).where(eq(appointments.id, row.id));
}
