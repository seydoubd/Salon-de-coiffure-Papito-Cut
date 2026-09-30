import { UserRoundX } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { resolvePeriod } from "@/lib/domain/dates";
import { addDays } from "date-fns";
import { formatDate, formatNumber } from "@/lib/format";
import type { AuthContext } from "@/server/auth/session";
import { getEmployeeDetail, listAppointments } from "@/server/queries/records";
import { TodayAppointments } from "./today-appointments";

/** Tableau de bord personnel d'une coiffeuse : son CA, ses commissions, ses rendez-vous. */
export async function StylistDashboard({ auth }: { auth: AuthContext }) {
  const tz = auth.salon.timezone;
  const employeeId = auth.user.employeeId;
  if (!employeeId) {
    return (
      <EmptyState
        icon={UserRoundX}
        title="Compte non relié à une fiche coiffeur"
        description="Demandez au propriétaire de relier votre compte à votre fiche employé."
      />
    );
  }
  const today = resolvePeriod("today", tz);
  const month = resolvePeriod("month", tz);
  const [dayDetail, monthDetail, upcoming] = await Promise.all([
    getEmployeeDetail(auth.salon.id, employeeId, today),
    getEmployeeDetail(auth.salon.id, employeeId, month),
    listAppointments(auth.salon.id, { start: today.start, end: addDays(today.start, 7) }, employeeId),
  ]);
  const currency = auth.salon.currency;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="kicker mb-2 capitalize">{formatDate(new Date(), "EEEE d MMMM", tz)}</div>
        <h1 className="text-[26px] font-bold tracking-[-0.02em] sm:text-3xl">
          Bonjour {auth.user.fullName.split(" ")[0]}
        </h1>
        <p className="text-muted-foreground mt-1 text-[15px] italic">Votre activité personnelle.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <span className="kicker-muted">Mon CA aujourd&apos;hui</span>
          <Money amount={dayDetail?.stats.revenue ?? 0} currency={currency} className="mt-3 block text-[26px]" />
          <p className="text-muted-foreground mt-1 text-sm">
            {formatNumber(dayDetail?.stats.services ?? 0)} prestation(s)
          </p>
        </Card>
        <Card className="p-5">
          <span className="kicker-muted">Mon CA ce mois</span>
          <Money amount={monthDetail?.stats.revenue ?? 0} currency={currency} className="mt-3 block text-[26px]" />
          <p className="text-muted-foreground mt-1 text-sm">
            {formatNumber(monthDetail?.stats.customers ?? 0)} cliente(s)
          </p>
        </Card>
        <Card className="bg-brand-soft p-5">
          <span className="kicker">Mes commissions ce mois</span>
          <Money amount={monthDetail?.commissions.total ?? 0} currency={currency} className="mt-3 block text-[26px]" />
          <p className="text-accent-foreground mt-1 text-sm">
            dont {formatNumber(monthDetail?.commissions.pending ?? 0)} {currency} à percevoir
          </p>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Mes prochains rendez-vous</CardTitle>
          </CardHeader>
          <CardContent>
            <TodayAppointments rows={upcoming.filter((a) => a.status !== "CANCELLED")} tz={tz} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Mes prestations du mois</CardTitle>
          </CardHeader>
          <CardContent>
            {monthDetail?.byService.length ? (
              <ul className="divide-border divide-y">
                {monthDetail.byService.map((s) => (
                  <li key={s.name} className="flex items-center justify-between py-3 text-[15px]">
                    <span className="font-semibold">
                      {s.name} <span className="text-muted-foreground">×{s.quantity}</span>
                    </span>
                    <span className="text-right">
                      <Money amount={s.revenue} currency={currency} />
                      <span className="text-muted-foreground block text-xs">
                        commission {formatNumber(s.commission)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground py-8 text-center text-sm">Aucune prestation ce mois-ci.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
