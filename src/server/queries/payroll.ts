import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { employeeAdvances, employeePayouts, employees, users } from "@/server/db/schema";
import { payrollBalance } from "@/server/services/payroll";

/** Paie d'un coiffeur : solde de la période, avances à déduire, historique des paies. */
export async function getEmployeePayroll(
  salonId: string,
  timezone: string,
  employeeId: string,
  from: string,
  to: string,
) {
  const ctx = { db, salonId, timezone };
  const [balance, advances, payouts] = await Promise.all([
    payrollBalance(ctx, employeeId, from, to),
    db
      .select()
      .from(employeeAdvances)
      .where(
        and(
          eq(employeeAdvances.salonId, salonId),
          eq(employeeAdvances.employeeId, employeeId),
          isNull(employeeAdvances.payoutId),
          isNull(employeeAdvances.cancelledAt),
        ),
      )
      .orderBy(desc(employeeAdvances.date), desc(employeeAdvances.createdAt)),
    db
      .select()
      .from(employeePayouts)
      .where(and(eq(employeePayouts.salonId, salonId), eq(employeePayouts.employeeId, employeeId)))
      .orderBy(desc(employeePayouts.createdAt))
      .limit(12),
  ]);
  return { balance, advances, payouts };
}

/** Bulletin de paie imprimable. */
export async function getPayout(salonId: string, id: string) {
  const [row] = await db
    .select({
      payout: employeePayouts,
      employee: { firstName: employees.firstName, lastName: employees.lastName },
      paidBy: users.fullName,
    })
    .from(employeePayouts)
    .innerJoin(employees, eq(employees.id, employeePayouts.employeeId))
    .leftJoin(users, eq(users.id, employeePayouts.createdById))
    .where(and(eq(employeePayouts.salonId, salonId), eq(employeePayouts.id, id)));
  if (!row) return null;
  const advances = await db
    .select()
    .from(employeeAdvances)
    .where(and(eq(employeeAdvances.salonId, salonId), eq(employeeAdvances.payoutId, id)))
    .orderBy(employeeAdvances.date);
  return { ...row, advances };
}
