import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { estimateWaits } from "@/lib/domain/queue";
import { db } from "@/server/db";
import { employees, queueTickets, services } from "@/server/db/schema";

const preferred = alias(employees, "preferred");

export type QueueTicketRow = Awaited<ReturnType<typeof listQueue>>["tickets"][number];

/** Tickets du jour avec prestation, coiffeurs et attente estimée. */
export async function listQueue(salonId: string, day: string, now: Date = new Date()) {
  const [rows, barbers] = await Promise.all([
    db
      .select({
        id: queueTickets.id,
        number: queueTickets.number,
        status: queueTickets.status,
        customerName: queueTickets.customerName,
        customerId: queueTickets.customerId,
        serviceId: queueTickets.serviceId,
        serviceName: services.name,
        durationMinutes: services.durationMinutes,
        preferredEmployeeId: queueTickets.preferredEmployeeId,
        preferredName: preferred.firstName,
        employeeId: queueTickets.employeeId,
        employeeName: employees.firstName,
        calledAt: queueTickets.calledAt,
        finishedAt: queueTickets.finishedAt,
        saleId: queueTickets.saleId,
        createdAt: queueTickets.createdAt,
      })
      .from(queueTickets)
      .leftJoin(services, eq(services.id, queueTickets.serviceId))
      .leftJoin(employees, eq(employees.id, queueTickets.employeeId))
      .leftJoin(preferred, eq(preferred.id, queueTickets.preferredEmployeeId))
      .where(and(eq(queueTickets.salonId, salonId), eq(queueTickets.day, day)))
      .orderBy(asc(queueTickets.number)),
    db
      .select({ id: employees.id, firstName: employees.firstName, color: employees.color })
      .from(employees)
      .where(and(eq(employees.salonId, salonId), eq(employees.status, "ACTIVE"), isNull(employees.deletedAt)))
      .orderBy(asc(employees.firstName)),
  ]);

  const busy = rows
    .filter((t) => t.status === "IN_PROGRESS" && t.employeeId)
    .map((t) => ({
      employeeId: t.employeeId!,
      remainingMinutes:
        (t.durationMinutes ?? 30) - Math.floor((now.getTime() - (t.calledAt ?? now).getTime()) / 60_000),
    }));
  const waits = estimateWaits(
    rows.filter((t) => t.status === "WAITING"),
    busy,
    barbers.map((b) => b.id),
  );
  return {
    tickets: rows.map((t) => ({ ...t, waitMinutes: waits.get(t.id) ?? null })),
    barbers,
  };
}
