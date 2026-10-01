import { ArrowLeft, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarList } from "@/components/charts/bar-list";
import { EditEmployeeButton } from "@/components/employees/employee-dialogs";
import { PayrollPanel } from "@/components/employees/payroll-panel";
import { Money } from "@/components/shared/money";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COMPENSATION_LABELS } from "@/lib/domain/constants";
import { computeEstimatedPay } from "@/lib/domain/commissions";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import {
  formatDate,
  formatNumber,
  formatPercentBps,
  formatPhone,
  formatSaleNumber,
  fullName,
  initials,
} from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { periodFromParams } from "@/server/period";
import { getCurrentCash } from "@/server/queries/analytics";
import { getEmployeePayroll } from "@/server/queries/payroll";
import { getEmployeeDetail } from "@/server/queries/records";

export const metadata: Metadata = { title: "Fiche coiffeur" };

export default async function EmployeePage({ params, searchParams }: PageProps<"/coiffeurs/[id]">) {
  const { user, salon } = await requirePageAuth(["employees.view"]);
  const { id } = await params;
  const p = periodFromParams(await searchParams, salon.timezone, "month");
  const detail = await getEmployeeDetail(salon.id, id, p.range);
  if (!detail) notFound();
  const { employee: e, stats, byService, recent, commissions } = detail;
  const tz = salon.timezone;
  const currency = salon.currency;
  const showPay = can(user.role, "employees.compensation");
  const lastDay = toYmd(new Date(p.range.end.getTime() - 1), tz);
  const canPay = can(user.role, "commissions.pay");
  const [payroll, cash] = canPay
    ? await Promise.all([
        getEmployeePayroll(salon.id, tz, e.id, p.fromYmd, lastDay),
        getCurrentCash({ salonId: salon.id, tz }),
      ])
    : [null, null];

  return (
    <div className="flex flex-col gap-6">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/coiffeurs">
          <ArrowLeft /> Équipe
        </Link>
      </Button>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span
            className="grid size-16 shrink-0 place-items-center rounded-full text-xl font-bold text-white"
            style={{ backgroundColor: e.color }}
          >
            {initials(fullName(e))}
          </span>
          <div className="min-w-0">
            <div className="kicker mb-1">{e.jobTitle}</div>
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.02em] sm:text-3xl">{fullName(e)}</h1>
            <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-2 text-sm">
              {e.phone && (
                <a href={`tel:${e.phone}`} className="hover:text-foreground inline-flex items-center gap-1">
                  <Phone className="size-3.5" /> {formatPhone(e.phone)}
                </a>
              )}
              {e.hireDate && <span>Depuis le {formatDate(e.hireDate, "d MMMM yyyy")}</span>}
              {e.status === "INACTIVE" && <Badge variant="outline">Inactif</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(user.role, "employees.manage") && (
            <EditEmployeeButton
              id={e.id}
              canEditCompensation={showPay}
              values={{
                firstName: e.firstName,
                lastName: e.lastName,
                phone: e.phone ?? "",
                jobTitle: e.jobTitle,
                status: e.status,
                hireDate: e.hireDate ?? "",
                color: e.color,
                compensationType: e.compensationType,
                fixedSalary: e.fixedSalary,
                commissionPercent: e.commissionRate / 100,
              }}
            />
          )}
        </div>
      </div>

      <PeriodFilter value={p.period} from={p.from} to={p.to} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Chiffre d'affaires" value={<Money amount={stats.revenue} currency={currency} />} />
        <StatCard label="Prestations" value={<span className="font-extrabold">{formatNumber(stats.services)}</span>} />
        <StatCard
          label="Clients servis"
          value={<span className="font-extrabold">{formatNumber(stats.customers)}</span>}
        />
        <StatCard
          label="Commissions"
          value={<Money amount={commissions.total} currency={currency} />}
          hint={
            <span className="text-muted-foreground text-xs">
              {formatNumber(commissions.paid)} payées · {formatNumber(commissions.pending)} en attente
            </span>
          }
        />
      </div>

      {showPay && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="kicker-muted">Rémunération</div>
              <div className="mt-1.5 text-lg font-bold">
                {COMPENSATION_LABELS[e.compensationType]}
                {e.compensationType !== "FIXED" && (
                  <span className="text-muted-foreground"> · commission {formatPercentBps(e.commissionRate)}</span>
                )}
              </div>
              {e.compensationType !== "COMMISSION" && (
                <div className="text-muted-foreground text-sm">
                  Fixe mensuel : {formatNumber(e.fixedSalary)} {currency}
                </div>
              )}
            </div>
            {p.period === "month" && (
              <div className="text-right">
                <div className="kicker-muted">Estimation du mois</div>
                <Money
                  amount={computeEstimatedPay(e, commissions.total)}
                  currency={currency}
                  className="mt-1.5 block text-2xl"
                />
              </div>
            )}
          </div>
        </Card>
      )}

      {payroll && (
        <PayrollPanel
          employeeId={e.id}
          employeeName={e.firstName}
          from={p.fromYmd}
          to={lastDay}
          today={toYmd(new Date(), tz)}
          balance={payroll.balance}
          advances={payroll.advances}
          payouts={payroll.payouts}
          registerOpen={!!cash}
          currency={currency}
        />
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_1.5fr]">
        <Card>
          <CardHeader>
            <div className="kicker">Sur la période</div>
            <CardTitle className="text-lg">Prestations réalisées</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              currency={currency}
              empty="Aucune prestation sur la période."
              items={byService.map((s) => ({
                label: s.name,
                value: s.revenue,
                color: e.color,
                sub: `× ${s.quantity}`,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="kicker">Détail</div>
            <CardTitle className="text-lg">Dernières prestations</CardTitle>
          </CardHeader>
          <CardContent className="p-0 sm:p-0">
            {recent.length === 0 ? (
              <p className="text-muted-foreground px-6 pb-6 text-sm">Aucune prestation sur la période.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vente</TableHead>
                    <TableHead>Prestation</TableHead>
                    <TableHead className="text-right">Montant</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Commission</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recent.map((r, i) => (
                    <TableRow key={`${r.saleId}-${i}`} className={r.status === "CANCELLED" ? "opacity-50" : undefined}>
                      <TableCell>
                        <Link href={`/ventes/${r.saleId}`} className="hover:text-brand font-bold">
                          {formatSaleNumber(r.number)}
                        </Link>
                        <div className="text-muted-foreground text-xs">
                          {formatDate(r.createdAt, "d MMM HH:mm", tz)} · {r.customerName ?? "Passage"}
                        </div>
                      </TableCell>
                      <TableCell>
                        {r.name}
                        {r.status === "CANCELLED" && (
                          <Badge variant="destructive" className="ml-2">
                            Annulée
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Money amount={r.lineTotal - r.refundedAmount} currency={currency} />
                      </TableCell>
                      <TableCell className="hidden text-right sm:table-cell">
                        {formatNumber(r.commissionAmount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
