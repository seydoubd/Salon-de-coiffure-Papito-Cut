import type { Metadata } from "next";
import { AppointmentBoard } from "@/components/appointments/appointment-board";
import { PageHeader } from "@/components/shared/page-header";
import { dayRange, eachDay, shiftYmd, toYmd, weekRange, weekdayKey } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { formatDate } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { DEFAULT_OPENING_HOURS } from "@/server/services/settings";
import { getCustomerBrief, getPosCatalog, getSalonProfile, listAppointments } from "@/server/queries/records";

export const metadata: Metadata = { title: "Rendez-vous" };

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/;

export default async function AppointmentsPage({ searchParams }: PageProps<"/rendez-vous">) {
  const { user, salon } = await requirePageAuth(["appointments.view", "appointments.viewOwn"]);
  const sp = await searchParams;
  const tz = salon.timezone;
  const today = toYmd(new Date(), tz);
  const date = YMD.test(param(sp, "date") ?? "") ? param(sp, "date")! : today;
  const view = param(sp, "vue") === "semaine" ? "week" : "day";
  const range = view === "week" ? weekRange(date, tz) : dayRange(date, tz);

  const seeAll = can(user.role, "appointments.view");
  const canManage = can(user.role, "appointments.manage");
  // Un coiffeur sans fiche employé liée ne voit aucun rendez-vous.
  const ownEmployeeId = seeAll ? undefined : user.employeeId;

  const [rows, catalog, profile] = await Promise.all([
    seeAll || ownEmployeeId ? listAppointments(salon.id, range, ownEmployeeId ?? undefined) : Promise.resolve([]),
    getPosCatalog(salon.id),
    getSalonProfile(salon.id),
  ]);

  const clientId = param(sp, "client");
  const prefill =
    canManage && param(sp, "nouveau") === "1"
      ? { customer: clientId && UUID.test(clientId) ? await getCustomerBrief(salon.id, clientId) : null }
      : null;

  // Plage horaire affichée : horaires d'ouverture du jour, élargis aux rendez-vous hors horaires.
  const hoursOfDay = (profile?.openingHours ?? DEFAULT_OPENING_HOURS)[weekdayKey(date)];
  let start = Number(hoursOfDay.open.slice(0, 2));
  let end = Math.ceil(Number(hoursOfDay.close.slice(0, 2)) + Number(hoursOfDay.close.slice(3, 5)) / 60);
  for (const a of rows) {
    const h = Number(formatDate(a.startsAt, "H", tz));
    start = Math.min(start, h);
    end = Math.max(end, Math.ceil(h + (a.durationMinutes + 59) / 60));
  }
  const employees = seeAll ? catalog.employees : catalog.employees.filter((e) => e.id === ownEmployeeId);

  return (
    <div className="flex flex-col">
      <PageHeader
        kicker="Planning"
        title="Rendez-vous"
        description={seeAll ? "Tout le salon, coiffeur par coiffeur." : "Vos rendez-vous."}
      />
      <AppointmentBoard
        view={view}
        date={date}
        today={today}
        days={eachDay(range, tz)}
        prevDate={shiftYmd(date, view === "week" ? -7 : -1)}
        nextDate={shiftYmd(date, view === "week" ? 7 : 1)}
        appointments={rows}
        employees={employees}
        services={catalog.services}
        hours={{ start: Math.max(0, start), end: Math.min(24, Math.max(end, start + 1)) }}
        tz={tz}
        currency={salon.currency}
        salonName={salon.name}
        canManage={canManage}
        canPos={can(user.role, "pos.use")}
        canUpdateOwn={can(user.role, "appointments.updateOwnStatus")}
        prefill={prefill}
      />
    </div>
  );
}
