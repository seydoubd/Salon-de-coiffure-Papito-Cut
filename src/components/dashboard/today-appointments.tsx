import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { APPOINTMENT_STATUS_LABELS } from "@/lib/domain/constants";
import { formatDate, fullName } from "@/lib/format";
import type { AppointmentRow } from "@/server/queries/records";

const tone = {
  SCHEDULED: "default",
  CONFIRMED: "brand",
  ARRIVED: "warning",
  COMPLETED: "success",
  CANCELLED: "destructive",
  NO_SHOW: "destructive",
} as const;

export function TodayAppointments({ rows, tz }: { rows: AppointmentRow[]; tz: string }) {
  if (!rows.length)
    return <EmptyState icon={CalendarDays} title="Aucun rendez-vous" description="L'agenda du jour est libre." />;
  return (
    <ul className="divide-border divide-y">
      {rows.map((a) => (
        <li key={a.id}>
          <Link
            href={`/rendez-vous?date=${formatDate(a.startsAt, "yyyy-MM-dd", tz)}`}
            className="hover:bg-muted/60 -mx-2 flex items-center gap-4 rounded-[10px] px-2 py-3"
          >
            <span className="tabular w-12 text-sm font-bold">{formatDate(a.startsAt, "HH:mm", tz)}</span>
            <span className="h-9 w-1 rounded-full" style={{ background: a.employeeColor ?? "var(--border)" }} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-bold">
                {a.customerFirstName
                  ? fullName({ firstName: a.customerFirstName, lastName: a.customerLastName })
                  : "Cliente"}
              </div>
              <div className="text-muted-foreground truncate text-sm">
                {a.serviceName} · <span className="italic">{a.employeeName}</span>
              </div>
            </div>
            <Badge variant={tone[a.status]}>{APPOINTMENT_STATUS_LABELS[a.status]}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}
