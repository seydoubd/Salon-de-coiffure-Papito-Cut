import {
  FileSpreadsheet,
  FileText,
  History,
  Hourglass,
  Info,
  Landmark,
  Package,
  Store,
  TicketCheck,
  Vault,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { IncomeExpenseChart } from "@/components/charts/income-expense-chart";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard, Trend } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buildIncomeStatement, buildTreasury, mergeMonthly } from "@/lib/domain/accounting";
import { EXPENSE_PAYMENT_METHOD_LABELS } from "@/lib/domain/constants";
import { lastMonths } from "@/lib/domain/dates";
import { formatDate, formatNumber, formatPercentBps } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requirePageAuth } from "@/server/auth/guard";
import { periodFromParams } from "@/server/period";
import {
  getExpensesByCategory,
  getExpensesByMethod,
  getIncomeBreakdown,
  getMonthlyEvolution,
  getPaymentsByMethod,
} from "@/server/queries/analytics";
import { getCardsReport } from "@/server/queries/cards";
import { listUnpaidByCustomer } from "@/server/queries/records";
import { getProductSales, listSupplierBalances } from "@/server/queries/stock";

export const metadata: Metadata = { title: "Comptabilité" };

export default async function AccountingPage({ searchParams }: PageProps<"/comptabilite">) {
  const { salon } = await requirePageAuth(["accounting.view"]);
  const sp = await searchParams;
  const tz = salon.timezone;
  const currency = salon.currency;
  const p = periodFromParams(sp, tz, "month");
  const scope = { salonId: salon.id, tz };
  const evolution = lastMonths(12, tz);
  // Depuis le début : tous les encaissements et toutes les dépenses, tous mois confondus.
  const allTime = { start: new Date("2000-01-01T00:00:00Z"), end: new Date("2100-01-01T00:00:00Z") };

  const [
    income,
    previousIncome,
    byCategory,
    prevByCategory,
    payIn,
    payOut,
    monthly,
    cards,
    productSales,
    supplierBalances,
    allIn,
    allOut,
    unpaid,
  ] = await Promise.all([
    getIncomeBreakdown(scope, p.range),
    getIncomeBreakdown(scope, p.previous),
    getExpensesByCategory(scope, p.range),
    getExpensesByCategory(scope, p.previous),
    getPaymentsByMethod(scope, p.range),
    getExpensesByMethod(scope, p.range),
    getMonthlyEvolution(scope, evolution.range),
    getCardsReport(salon.id, p.range),
    getProductSales(scope, p.range),
    listSupplierBalances(salon.id),
    getPaymentsByMethod(scope, allTime),
    getExpensesByMethod(scope, allTime),
    listUnpaidByCustomer(salon.id),
  ]);
  const unpaidTotal = unpaid.reduce((a, r) => a + r.due, 0);
  const unpaidSales = unpaid.reduce((a, r) => a + r.count, 0);
  const consignmentDue = supplierBalances.reduce((a, s) => a + Math.max(0, s.balance), 0);
  const consigned = groupProductSales(productSales.lines.filter((r) => r.consignment));
  const owned = groupProductSales(productSales.lines.filter((r) => !r.consignment));

  const sumExpenses = (rows: { amount: number }[]) => rows.reduce((a, r) => a + r.amount, 0);
  const statement = buildIncomeStatement({ ...income, expenses: sumExpenses(byCategory) });
  const previous = buildIncomeStatement({ ...previousIncome, expenses: sumExpenses(prevByCategory) });
  const treasury = buildTreasury(
    payIn,
    payOut.map((r) => ({ method: r.method, amount: r.amount })),
  );
  const remaining = buildTreasury(
    allIn,
    allOut.map((r) => ({ method: r.method, amount: r.amount })),
  );
  const months = mergeMonthly(evolution.months, monthly.revenue, monthly.expenses).map((m) => {
    const date = new Date(`${m.month}-15T12:00:00Z`);
    return { ...m, label: formatDate(date, "MMM", "UTC"), fullLabel: formatDate(date, "MMMM yyyy", "UTC") };
  });
  const accountingExport = (format: "xlsx" | "pdf") =>
    `/api/exports?${new URLSearchParams({
      period: p.period,
      ...(p.from ? { from: p.from } : {}),
      ...(p.to ? { to: p.to } : {}),
      rapport: "comptable",
      format,
    })}`;
  const yearTotals = months.reduce(
    (a, m) => ({ revenue: a.revenue + m.revenue, expenses: a.expenses + m.expenses, result: a.result + m.result }),
    { revenue: 0, expenses: 0, result: 0 },
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        kicker="Finances"
        title="Comptabilité"
        description="Compte de résultat, trésorerie et évolution du salon."
        className="mb-0 sm:mb-0"
        actions={
          <Button asChild variant="outline">
            <Link href="/caisse/journal">
              <History /> Journal de caisse
            </Link>
          </Button>
        }
      />

      <Card data-testid="cash-remaining">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Vault className="text-faint size-[18px]" /> Reste en caisse
          </CardTitle>
          <CardDescription>
            Depuis le début, tous mois confondus : total encaissé moins toutes les dépenses.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <div className="kicker-muted">Total encaissé</div>
              <Money amount={remaining.inflow} currency={currency} className="mt-1.5 block text-xl font-extrabold" />
            </div>
            <div>
              <div className="kicker-muted">Total des dépenses</div>
              <Money amount={remaining.outflow} currency={currency} className="mt-1.5 block text-xl font-extrabold" />
            </div>
            <div>
              <div className="kicker-muted">Reste</div>
              <Money
                amount={remaining.balance}
                currency={currency}
                className={cn("mt-1.5 block text-2xl font-extrabold", remaining.balance < 0 && "text-destructive")}
              />
            </div>
          </div>
          {remaining.rows.length > 1 && (
            <div className="border-border flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-sm">
              {remaining.rows.map((r) => (
                <span key={r.method} className="text-muted-foreground">
                  {EXPENSE_PAYMENT_METHOD_LABELS[r.method]} :{" "}
                  <span className={cn("tabular text-foreground font-bold", r.balance < 0 && "text-destructive")}>
                    {formatNumber(r.balance)} {currency}
                  </span>
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card data-testid="receivables">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Hourglass className="text-faint size-[18px]" /> Clients qui n&apos;ont pas encore payé
          </CardTitle>
          <CardDescription>
            Ventes « payer plus tard » non soldées, toutes dates. Elles sont déjà comptées dans le chiffre
            d&apos;affaires ; l&apos;argent n&apos;est pas encore en caisse.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div>
            <div className="kicker-muted">Reste à encaisser</div>
            <span data-testid="receivables-total">
              <Money amount={unpaidTotal} currency={currency} className="mt-1.5 block text-2xl font-extrabold" />
            </span>
            <div className="text-muted-foreground text-sm">
              {formatNumber(unpaidSales)} vente(s), {formatNumber(unpaid.length)} client(s)
            </div>
          </div>
          {unpaid.length > 0 ? (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead className="text-right">Ventes</TableHead>
                    <TableHead className="text-right">Depuis le</TableHead>
                    <TableHead className="text-right">Reste dû</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unpaid.map((r) => (
                    <TableRow key={`${r.customerId}-${r.name}`} data-testid="receivable-row">
                      <TableCell className="font-semibold">{r.name}</TableCell>
                      <TableCell className="tabular text-right">{formatNumber(r.count)}</TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {formatDate(r.oldest, "d MMM yyyy", tz)}
                      </TableCell>
                      <TableCell className="tabular text-right font-bold whitespace-nowrap">
                        {formatNumber(r.due)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Link
                href="/ventes?status=UNPAID"
                className="text-foreground text-sm font-semibold underline underline-offset-2"
              >
                Voir les ventes et encaisser
              </Link>
            </>
          ) : (
            <p className="text-muted-foreground text-sm">Aucun client ne doit d&apos;argent au salon.</p>
          )}
        </CardContent>
      </Card>

      <PeriodFilter value={p.period} from={p.from} to={p.to} />

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="kicker-muted">Pour le comptable</div>
          <div className="mt-1 font-bold">Dossier de la période</div>
          <p className="text-muted-foreground text-sm">
            Ventes par moyen de paiement, dépenses par catégorie, achats de stock, paie des coiffeurs et versements
            dépôt-vente.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button asChild variant="brand">
            <a href={accountingExport("xlsx")} data-testid="accounting-xlsx">
              <FileSpreadsheet /> Excel
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={accountingExport("pdf")} data-testid="accounting-pdf">
              <FileText /> PDF
            </a>
          </Button>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Chiffre d'affaires net"
          value={<Money amount={statement.netRevenue} currency={currency} />}
          hint={<Trend current={statement.netRevenue} previous={previous.netRevenue} label="vs période précédente" />}
        />
        <StatCard
          label="Dépenses"
          value={<Money amount={statement.expenses} currency={currency} />}
          hint={
            <Trend current={statement.expenses} previous={previous.expenses} invert label="vs période précédente" />
          }
        />
        <StatCard
          label="Résultat estimé"
          value={
            <Money
              amount={statement.estimatedResult}
              currency={currency}
              className={cn(statement.estimatedResult < 0 && "text-destructive")}
            />
          }
          hint={
            <span className="text-muted-foreground text-sm">
              {statement.marginBps === null
                ? "Aucun chiffre d'affaires"
                : `Marge ${formatPercentBps(statement.marginBps)}`}
            </span>
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Compte de résultat</CardTitle>
            <CardDescription>Ventes non annulées de la période, dépenses saisies à leur date.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col text-[15px]">
            <Line label="Prestations et forfaits vendus" amount={statement.gross} currency={currency} />
            <Line label="Remises accordées" amount={-statement.discounts} currency={currency} muted />
            <Line label="Remboursements" amount={-statement.refunds} currency={currency} muted />
            <Line label="Chiffre d'affaires net" amount={statement.netRevenue} currency={currency} total />
            <Line
              label="dont pas encore payé par les clients"
              amount={-statement.unpaid}
              currency={currency}
              muted
              testId="income-unpaid"
            />
            <Line
              label="Chiffre d'affaires réellement encaissé"
              amount={statement.collectedRevenue}
              currency={currency}
              muted
            />
            {byCategory.map((c) => (
              <Line
                key={c.code}
                label={c.category}
                sub={`${formatNumber(c.count)} dépense(s)`}
                amount={-c.amount}
                currency={currency}
                muted
              />
            ))}
            {!byCategory.length && <Line label="Dépenses" amount={0} currency={currency} muted />}
            <Line label="Résultat après dépenses" amount={statement.operatingResult} currency={currency} total />
            <Line
              label="Commissions dues non payées"
              amount={-statement.pendingCommissions}
              currency={currency}
              muted
            />
            <Line label="Résultat estimé" amount={statement.estimatedResult} currency={currency} total strong />
            <p className="text-muted-foreground mt-3 text-sm">
              Une vente à payer plus tard compte dans le chiffre d&apos;affaires dès le jour de la prestation, mais elle
              n&apos;est pas de l&apos;argent encaissé : elle entre en caisse quand le client règle.
            </p>
            <p className="text-muted-foreground mt-3 text-sm">
              Les commissions déjà payées aux coiffeurs figurent dans les dépenses (catégorie Salaires).
            </p>
          </CardContent>
        </Card>

        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Landmark className="text-faint size-[18px]" /> Trésorerie par moyen de paiement
              </CardTitle>
              <CardDescription>Encaissements nets des remboursements, moins les dépenses payées.</CardDescription>
            </CardHeader>
            <CardContent>
              {treasury.rows.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Moyen</TableHead>
                      <TableHead className="text-right">Entrées</TableHead>
                      <TableHead className="text-right">Sorties</TableHead>
                      <TableHead className="text-right">Solde</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {treasury.rows.map((r) => (
                      <TableRow key={r.method}>
                        <TableCell className="font-semibold">{EXPENSE_PAYMENT_METHOD_LABELS[r.method]}</TableCell>
                        <TableCell className="tabular text-right whitespace-nowrap">{formatNumber(r.inflow)}</TableCell>
                        <TableCell className="tabular text-right whitespace-nowrap">
                          {formatNumber(r.outflow)}
                        </TableCell>
                        <TableCell className={cn("tabular text-right font-bold", r.balance < 0 && "text-destructive")}>
                          {formatNumber(r.balance)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell>Total ({currency})</TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {formatNumber(treasury.inflow)}
                      </TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {formatNumber(treasury.outflow)}
                      </TableCell>
                      <TableCell className={cn("tabular text-right", treasury.balance < 0 && "text-destructive")}>
                        {formatNumber(treasury.balance)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              ) : (
                <p className="text-muted-foreground py-6 text-center text-sm">Aucun mouvement sur la période.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TicketCheck className="text-faint size-[18px]" /> Forfaits prépayés
              </CardTitle>
              <CardDescription>
                Les forfaits comptent dans le chiffre d&apos;affaires le jour où ils sont payés.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 text-[15px]">
              <div>
                <div className="kicker-muted">Vendus sur la période</div>
                <div className="mt-1.5">
                  <Money amount={cards.sold.revenue} currency={currency} />
                </div>
                <div className="text-muted-foreground text-sm">{formatNumber(cards.sold.count)} forfait(s)</div>
              </div>
              <div>
                <div className="kicker-muted">Séances encore dues</div>
                <div className="mt-1.5">
                  <Money amount={cards.outstanding.value} currency={currency} />
                </div>
                <div className="text-muted-foreground text-sm">
                  {formatNumber(cards.outstanding.sessions)} séance(s), {formatNumber(cards.outstanding.cards)}{" "}
                  client(s)
                </div>
              </div>
              <p className="text-muted-foreground col-span-2 text-sm">
                Les séances dues ont déjà été encaissées : c&apos;est un engagement envers les clients, pas une recette
                à venir.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {productSales.lines.some((r) => r.cost === 0) && (
        <p className="text-warning text-sm font-semibold">
          Un produit sans prix d&apos;achat compte entièrement comme marge : renseignez son prix d&apos;achat (ou son
          prix du déposant) dans Stock.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-2 [&>*]:min-w-0">
        <Card data-testid="consigned-sales">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Store className="text-faint size-[18px]" /> Dépôt-vente
            </CardTitle>
            <CardDescription>
              Produits confiés par un vendeur : ce qu&apos;il faut lui donner et ce que garde le salon.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <GroupTotals
              group={consigned}
              currency={currency}
              costLabel="À donner au vendeur"
              costTestId="product-sales-vendor"
            />
            <ProductSalesTable
              costLabel="À donner au vendeur"
              group={consigned}
              currency={currency}
              empty="Aucun produit en dépôt-vente vendu sur la période. Pour un produit confié par un vendeur, activez « Dépôt-vente » sur sa fiche dans Stock."
            />
            {supplierBalances.length > 0 && (
              <p className="text-muted-foreground text-sm">
                Il reste <Money amount={consignmentDue} currency={currency} className="text-foreground font-bold" /> à
                reverser aux vendeurs (toutes périodes, versements déduits).{" "}
                <Link
                  href="/stock?onglet=depot-vente"
                  className="text-foreground font-semibold underline underline-offset-2"
                >
                  Voir et payer
                </Link>
              </p>
            )}
          </CardContent>
        </Card>

        <Card data-testid="owned-sales">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Package className="text-faint size-[18px]" /> Produits du salon
            </CardTitle>
            <CardDescription>
              Produits achetés par le salon (prix d&apos;achat déjà payé) : rien à donner à un vendeur.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <GroupTotals group={owned} currency={currency} costLabel="Prix d'achat" />
            <ProductSalesTable
              costLabel="Prix d'achat"
              group={owned}
              currency={currency}
              empty="Aucun produit du salon vendu sur la période."
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Évolution sur 12 mois</CardTitle>
          <CardDescription>
            Sur 12 mois : CA <Money amount={yearTotals.revenue} currency={currency} className="font-bold" />, dépenses{" "}
            <Money amount={yearTotals.expenses} currency={currency} className="font-bold" />, résultat{" "}
            <Money amount={yearTotals.result} currency={currency} className="font-bold" />.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <IncomeExpenseChart data={months} currency={currency} />
          <details className="group">
            <summary className="text-muted-foreground cursor-pointer text-sm font-semibold">Voir le tableau</summary>
            <Table className="mt-3">
              <TableHeader>
                <TableRow>
                  <TableHead>Mois</TableHead>
                  <TableHead className="text-right">CA</TableHead>
                  <TableHead className="text-right">Dépenses</TableHead>
                  <TableHead className="text-right">Résultat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...months].reverse().map((m) => (
                  <TableRow key={m.month}>
                    <TableCell className="font-semibold capitalize">{m.fullLabel}</TableCell>
                    <TableCell className="tabular text-right whitespace-nowrap">{formatNumber(m.revenue)}</TableCell>
                    <TableCell className="tabular text-right whitespace-nowrap">{formatNumber(m.expenses)}</TableCell>
                    <TableCell className={cn("tabular text-right font-bold", m.result < 0 && "text-destructive")}>
                      {formatNumber(m.result)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </details>
        </CardContent>
      </Card>

      <div className="rounded-asym border-border bg-muted/60 text-muted-foreground flex gap-3 border p-4 text-sm">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          Comptabilité de gestion interne, calculée automatiquement à partir des ventes et des dépenses. Elle ne
          remplace pas une comptabilité certifiée ni les déclarations fiscales. Les exports détaillés sont dans{" "}
          <Link href="/rapports" className="text-foreground font-semibold underline underline-offset-2">
            Rapports
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

function Line({
  label,
  sub,
  amount,
  currency,
  muted,
  total,
  strong,
  testId,
}: {
  label: string;
  sub?: string;
  amount: number;
  currency: string;
  muted?: boolean;
  total?: boolean;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex items-baseline justify-between gap-3 py-2",
        total && "border-border border-t font-bold",
        strong && "text-lg",
        muted && "text-muted-foreground pl-3",
      )}
    >
      <span className="min-w-0">
        {label}
        {sub && <span className="ml-2 text-xs">{sub}</span>}
      </span>
      <Money
        amount={amount}
        currency={currency}
        className={cn(muted ? "font-semibold" : "font-extrabold", total && amount < 0 && "text-destructive")}
      />
    </div>
  );
}

type ProductSaleRow = Awaited<ReturnType<typeof getProductSales>>["lines"][number];
type ProductSaleGroup = {
  lines: ProductSaleRow[];
  totals: { quantity: number; revenue: number; cost: number; margin: number };
};

function groupProductSales(lines: ProductSaleRow[]): ProductSaleGroup {
  const totals = lines.reduce(
    (a, r) => ({
      quantity: a.quantity + r.quantity,
      revenue: a.revenue + r.revenue,
      cost: a.cost + r.cost,
      margin: a.margin + r.margin,
    }),
    { quantity: 0, revenue: 0, cost: 0, margin: 0 },
  );
  return { lines, totals };
}

function GroupTotals({
  group,
  currency,
  costLabel,
  costTestId,
}: {
  group: ProductSaleGroup;
  currency: string;
  costLabel: string;
  costTestId?: string;
}) {
  return (
    <div className="grid grid-cols-3 gap-4">
      <div>
        <div className="kicker-muted">Vendu</div>
        <div className="mt-1.5">
          <Money amount={group.totals.revenue} currency={currency} />
        </div>
        <div className="text-muted-foreground text-sm">{formatNumber(group.totals.quantity)} article(s)</div>
      </div>
      <div>
        <div className="kicker-muted">{costLabel}</div>
        <div className="mt-1.5" data-testid={costTestId}>
          <Money amount={group.totals.cost} currency={currency} />
        </div>
      </div>
      <div>
        <div className="kicker-muted">Notre marge</div>
        <div className="mt-1.5">
          <Money
            amount={group.totals.margin}
            currency={currency}
            className={cn(group.totals.margin < 0 && "text-destructive")}
          />
        </div>
      </div>
    </div>
  );
}

function ProductSalesTable({
  costLabel,
  group,
  currency,
  empty,
}: {
  costLabel: string;
  group: ProductSaleGroup;
  currency: string;
  empty: string;
}) {
  return (
    <div>
      {group.lines.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Produit</TableHead>
                <TableHead className="text-right">Qté</TableHead>
                <TableHead className="text-right">Vendu</TableHead>
                <TableHead className="text-right">{costLabel}</TableHead>
                <TableHead className="text-right">Notre marge</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {group.lines.map((r) => (
                <TableRow key={`${r.category}-${r.name}`}>
                  <TableCell>
                    <span className="font-semibold">{r.name}</span>
                    <div className="text-muted-foreground text-xs">{r.category}</div>
                  </TableCell>
                  <TableCell className="tabular text-right">{formatNumber(r.quantity)}</TableCell>
                  <TableCell className="tabular text-right whitespace-nowrap">{formatNumber(r.revenue)}</TableCell>
                  <TableCell className="tabular text-right whitespace-nowrap">{formatNumber(r.cost)}</TableCell>
                  <TableCell className={cn("tabular text-right font-bold", r.margin < 0 && "text-destructive")}>
                    {formatNumber(r.margin)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>Total ({currency})</TableCell>
                <TableCell className="tabular text-right">{formatNumber(group.totals.quantity)}</TableCell>
                <TableCell className="tabular text-right whitespace-nowrap">
                  {formatNumber(group.totals.revenue)}
                </TableCell>
                <TableCell className="tabular text-right whitespace-nowrap">
                  {formatNumber(group.totals.cost)}
                </TableCell>
                <TableCell className="tabular text-right whitespace-nowrap">
                  {formatNumber(group.totals.margin)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </div>
  );
}
