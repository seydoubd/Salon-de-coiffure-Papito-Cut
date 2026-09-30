import { CalendarDays, LockKeyhole, ShoppingBag, Wallet } from "lucide-react";
import Link from "next/link";
import { Money } from "@/components/shared/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { resolvePeriod } from "@/lib/domain/dates";
import { formatDate, formatNumber } from "@/lib/format";
import type { AuthContext } from "@/server/auth/session";
import { getCurrentCash, getRecentSales, getSummary } from "@/server/queries/analytics";
import { listAppointments } from "@/server/queries/records";
import { RecentActivity } from "./recent-activity";
import { TodayAppointments } from "./today-appointments";

export async function CashierDashboard({ auth }: { auth: AuthContext }) {
  const tz = auth.salon.timezone;
  const scope = { salonId: auth.salon.id, tz };
  const today = resolvePeriod("today", tz);
  const [summary, cash, recent, appointments] = await Promise.all([
    getSummary(scope, today),
    getCurrentCash(scope),
    getRecentSales(scope, 6),
    listAppointments(auth.salon.id, today),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="kicker mb-2 capitalize">{formatDate(new Date(), "EEEE d MMMM", tz)}</div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em] sm:text-3xl">
            Bonjour {auth.user.fullName.split(" ")[0]}
          </h1>
        </div>
        <Button asChild size="xl" variant="brand">
          <Link href="/caisse">
            <ShoppingBag /> Nouvelle vente
          </Link>
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className={cash ? "p-5" : "border-warning/40 bg-warning-soft p-5"}>
          <div className="flex items-center justify-between">
            <span className="kicker-muted">Caisse</span>
            {cash ? <Wallet className="text-success size-5" /> : <LockKeyhole className="text-warning size-5" />}
          </div>
          {cash ? (
            <>
              <Money amount={cash.expected} currency={auth.salon.currency} className="mt-3 block text-[26px]" />
              <p className="text-muted-foreground mt-1 text-sm">Ouverte à {formatDate(cash.openedAt, "HH:mm", tz)}</p>
            </>
          ) : (
            <>
              <p className="mt-3 text-lg font-bold">Caisse fermée</p>
              <Button asChild size="sm" className="mt-3">
                <Link href="/caisse/journal">Ouvrir la caisse</Link>
              </Button>
            </>
          )}
        </Card>
        <Card className="p-5">
          <span className="kicker-muted">Ventes du jour</span>
          <div className="mt-3 text-[26px] font-extrabold">{formatNumber(summary.salesCount)}</div>
          <p className="text-muted-foreground mt-1 text-sm">{formatNumber(summary.services)} prestation(s)</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="kicker-muted">Rendez-vous</span>
            <CalendarDays className="text-faint size-5" />
          </div>
          <div className="mt-3 text-[26px] font-extrabold">
            {appointments.filter((a) => a.status !== "CANCELLED").length}
          </div>
          <p className="text-muted-foreground mt-1 text-sm">aujourd&apos;hui</p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Rendez-vous du jour</CardTitle>
          </CardHeader>
          <CardContent>
            <TodayAppointments rows={appointments} tz={tz} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Dernières ventes</CardTitle>
          </CardHeader>
          <CardContent>
            <RecentActivity sales={recent} tz={tz} currency={auth.salon.currency} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
