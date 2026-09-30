import { UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NewEmployeeButton } from "@/components/employees/employee-dialogs";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodFilter } from "@/components/shared/period-filter";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { COMPENSATION_LABELS } from "@/lib/domain/constants";
import { computeEstimatedPay } from "@/lib/domain/commissions";
import { can } from "@/lib/domain/permissions";
import { formatNumber, formatPercentBps, fullName, initials } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { periodFromParams } from "@/server/period";
import { getEmployeePerformance } from "@/server/queries/analytics";

export const metadata: Metadata = { title: "Coiffeurs" };

export default async function EmployeesPage({ searchParams }: PageProps<"/coiffeurs">) {
  const { user, salon } = await requirePageAuth(["employees.view"]);
  const p = periodFromParams(await searchParams, salon.timezone, "month");
  const perf = await getEmployeePerformance({ salonId: salon.id, tz: salon.timezone }, p.range);
  const showPay = can(user.role, "employees.compensation");
  const total = perf.rows.reduce((a, r) => a + r.revenue, 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker="Équipe"
        title="Coiffeurs"
        description="Chiffre d'affaires, prestations et commissions de chaque membre de l'équipe."
        actions={can(user.role, "employees.manage") ? <NewEmployeeButton canEditCompensation={showPay} /> : null}
      />
      <PeriodFilter value={p.period} from={p.from} to={p.to} />
      {perf.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={UserRound}
            title="Aucun coiffeur"
            description="Ajoutez votre équipe pour attribuer les prestations en caisse."
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {perf.rows.map((r) => {
            const e = r.employee;
            const share = total > 0 ? Math.round((r.revenue / total) * 100) : 0;
            return (
              <Card key={e.id} className="hover:border-foreground/20 relative flex flex-col gap-4 p-5 transition">
                <div className="flex items-center gap-3">
                  <span
                    className="grid size-12 shrink-0 place-items-center rounded-full text-base font-bold text-white"
                    style={{ backgroundColor: e.color }}
                  >
                    {initials(fullName(e))}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/coiffeurs/${e.id}`}
                      className="block truncate text-[17px] font-extrabold after:absolute after:inset-0"
                    >
                      {fullName(e)}
                    </Link>
                    <div className="text-muted-foreground text-sm">{e.jobTitle}</div>
                  </div>
                  {e.status === "INACTIVE" && <Badge variant="outline">Inactif</Badge>}
                </div>
                <div>
                  <div className="kicker-muted">Chiffre d&apos;affaires</div>
                  <Money amount={r.revenue} currency={salon.currency} className="mt-1.5 block text-[26px]" />
                  <div className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full">
                    <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: e.color }} />
                  </div>
                  <div className="text-muted-foreground mt-1 text-xs">{share} % du CA de l&apos;équipe</div>
                </div>
                <div className="border-border grid grid-cols-3 gap-2 border-t pt-3 text-sm">
                  <div>
                    <div className="text-muted-foreground text-xs">Prestations</div>
                    <div className="font-bold">{formatNumber(r.services)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">Clientes</div>
                    <div className="font-bold">{formatNumber(r.customers)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">Commissions</div>
                    <div className="font-bold">{formatNumber(r.commissions)}</div>
                  </div>
                </div>
                {showPay && (
                  <div className="bg-muted flex items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-sm">
                    <span className="text-muted-foreground">
                      {COMPENSATION_LABELS[e.compensationType]}
                      {e.compensationType !== "FIXED" && ` · ${formatPercentBps(e.commissionRate)}`}
                    </span>
                    <span className="font-bold">
                      {r.pendingCommissions > 0 ? `${formatNumber(r.pendingCommissions)} à payer` : "À jour"}
                    </span>
                  </div>
                )}
                {showPay && p.period === "month" && (
                  <div className="text-muted-foreground text-xs">
                    Rémunération estimée du mois :{" "}
                    <span className="text-foreground font-bold">
                      {formatNumber(computeEstimatedPay(e, r.commissions))} {salon.currency}
                    </span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {perf.unassignedRevenue > 0 && (
        <p className="text-muted-foreground text-sm">
          <Money amount={perf.unassignedRevenue} currency={salon.currency} /> de chiffre d&apos;affaires n&apos;est
          attribué à aucun coiffeur.
        </p>
      )}
    </div>
  );
}
