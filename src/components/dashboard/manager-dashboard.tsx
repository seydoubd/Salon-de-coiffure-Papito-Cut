import { ArrowRight, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { BarList } from "@/components/charts/bar-list";
import { Donut } from "@/components/charts/donut";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { Money } from "@/components/shared/money";
import { Trend } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/domain/constants";
import { resolvePeriod, previousRange } from "@/lib/domain/dates";
import { PAYMENT_COLORS } from "@/lib/chart-colors";
import { formatDate, formatNumber } from "@/lib/format";
import type { AuthContext } from "@/server/auth/session";
import {
  getCurrentCash,
  getEmployeePerformance,
  getExpensesByCategory,
  getPaymentsByMethod,
  getRecentSales,
  getRevenueByService,
  getSummary,
} from "@/server/queries/analytics";
import { comparisonRanges, dailySeries, last30Days } from "@/server/queries/dashboard";
import { Hero } from "./hero";
import { LowStockAlert } from "./low-stock-alert";
import { RecentActivity } from "./recent-activity";

const COMPARISON_LABELS = {
  today: { title: "Aujourd'hui", vs: "vs hier" },
  week: { title: "Cette semaine", vs: "vs semaine précédente" },
  month: { title: "Ce mois", vs: "vs mois précédent" },
} as const;

export async function ManagerDashboard({ auth }: { auth: AuthContext }) {
  const tz = auth.salon.timezone;
  const currency = auth.salon.currency;
  const scope = { salonId: auth.salon.id, tz };
  const today = resolvePeriod("today", tz);
  const yesterday = previousRange("today", today, tz);
  const month = resolvePeriod("month", tz);
  const comparisons = comparisonRanges(tz);

  const [todaySummary, yesterdaySummary, cash, series, byService, perf, methods, expenseCats, recent, compared] =
    await Promise.all([
      getSummary(scope, today),
      getSummary(scope, yesterday),
      getCurrentCash(scope),
      dailySeries(scope, last30Days(tz)),
      getRevenueByService(scope, month, 8),
      getEmployeePerformance(scope, month),
      getPaymentsByMethod(scope, month),
      getExpensesByCategory(scope, month),
      getRecentSales(scope, 8),
      Promise.all(
        comparisons.map(async (c) => ({
          ...c,
          current: await getSummary(scope, c.range),
          before: await getSummary(scope, c.previous),
        })),
      ),
    ]);

  const firstName = auth.user.fullName.split(" ")[0];
  const topServices = [...byService].sort((a, b) => b.quantity - a.quantity).slice(0, 5);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="kicker mb-2 capitalize">{formatDate(new Date(), "EEEE d MMMM", tz)}</div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em] sm:text-3xl">Bonjour {firstName}</h1>
          <p className="text-muted-foreground mt-1 text-[15px] italic">Voici l&apos;activité de {auth.salon.name}.</p>
        </div>
        <Button asChild size="lg" variant="brand">
          <Link href="/caisse">
            <ShoppingBag /> Nouvelle vente
          </Link>
        </Button>
      </div>

      <LowStockAlert salonId={auth.salon.id} />

      <Hero
        kicker="Chiffre d'affaires · Aujourd'hui"
        amount={todaySummary.revenue}
        currency={currency}
        cornerLabel={auth.salon.name}
        sub={
          <span className="inline-flex items-center gap-2">
            Hier : {formatNumber(yesterdaySummary.revenue)} {currency}
            <span className="rounded-full bg-white/10 px-2 py-0.5">
              <Trend current={todaySummary.revenue} previous={yesterdaySummary.revenue} />
            </span>
          </span>
        }
        kpis={[
          { label: "Clients", value: formatNumber(todaySummary.customers) },
          { label: "Prestations", value: formatNumber(todaySummary.services) },
          { label: "Dépenses", value: formatNumber(todaySummary.expenses) },
          { label: "Bénéfice estimé", value: formatNumber(todaySummary.profit), accent: true },
          { label: "En caisse", value: cash ? formatNumber(cash.expected) : "Fermée" },
        ]}
      />

      <div className="grid gap-4 md:grid-cols-3">
        {compared.map((c) => (
          <Card key={c.period} className="p-5">
            <div className="kicker-muted">{COMPARISON_LABELS[c.period].title}</div>
            <Money amount={c.current.revenue} currency={currency} className="mt-3 block text-[26px]" />
            <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 text-sm">
              <Trend current={c.current.revenue} previous={c.before.revenue} />
              <span>{COMPARISON_LABELS[c.period].vs}</span>
            </div>
            <div className="border-border mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-sm">
              <div>
                <div className="text-muted-foreground text-xs">Ventes</div>
                <div className="font-bold">{formatNumber(c.current.salesCount)}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Panier moyen</div>
                <div className="font-bold">{formatNumber(c.current.averageBasket)}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Bénéfice</div>
                <div className="font-bold">{formatNumber(c.current.profit)}</div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <div className="kicker">30 derniers jours</div>
            <CardTitle className="text-lg">Chiffre d&apos;affaires par jour</CardTitle>
          </CardHeader>
          <CardContent>
            <RevenueChart data={series} currency={currency} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="kicker">Ce mois</div>
            <CardTitle className="text-lg">Moyens de paiement</CardTitle>
          </CardHeader>
          <CardContent>
            <Donut
              currency={currency}
              items={PAYMENT_METHODS.map((m) => ({
                key: m,
                label: PAYMENT_METHOD_LABELS[m],
                value: methods.find((x) => x.method === m)?.amount ?? 0,
                color: PAYMENT_COLORS[m],
              }))}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="kicker">Ce mois</div>
            <CardTitle className="text-lg">CA par prestation</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              currency={currency}
              items={byService.slice(0, 6).map((s) => ({ label: s.name, value: s.revenue }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="kicker">Ce mois</div>
            <CardTitle className="text-lg">CA par coiffeur</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              currency={currency}
              items={perf.rows
                .filter((r) => r.revenue > 0)
                .map((r) => ({
                  label: r.employee.firstName,
                  value: r.revenue,
                  color: r.employee.color,
                  sub: `${r.services} prest.`,
                }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="kicker">Ce mois</div>
            <CardTitle className="text-lg">Prestations les plus vendues</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              valueFormat="number"
              items={topServices.map((s) => ({ label: s.name, value: s.quantity, color: "var(--chart-2)" }))}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <div className="kicker">En direct</div>
              <CardTitle className="text-lg">Activité récente</CardTitle>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/ventes">
                Tout voir <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <RecentActivity sales={recent} tz={tz} currency={currency} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="kicker">Ce mois</div>
            <CardTitle className="text-lg">Dépenses par catégorie</CardTitle>
            <CardDescription>
              Total : <Money amount={expenseCats.reduce((a, e) => a + e.amount, 0)} currency={currency} />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              currency={currency}
              empty="Aucune dépense ce mois-ci."
              items={expenseCats.map((e) => ({ label: e.category, value: e.amount, color: "var(--chart-4)" }))}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
