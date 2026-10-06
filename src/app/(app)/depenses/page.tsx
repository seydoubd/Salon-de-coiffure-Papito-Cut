import { Package, Paperclip, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BarList } from "@/components/charts/bar-list";
import { DeleteExpenseButton, NewExpenseButton } from "@/components/expenses/expense-dialogs";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard, Trend } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EXPENSE_PAYMENT_METHOD_LABELS } from "@/lib/domain/constants";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { formatDate, formatNumber } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { param, periodFromParams } from "@/server/period";
import { getCurrentCash, getExpensesByCategory, getSummary } from "@/server/queries/analytics";
import { listExpenseCategories, listExpenses } from "@/server/queries/records";
import { listProducts } from "@/server/queries/stock";

export const metadata: Metadata = { title: "Dépenses" };

export default async function ExpensesPage({ searchParams }: PageProps<"/depenses">) {
  const { user, salon } = await requirePageAuth(["expenses.view", "expenses.create"]);
  const sp = await searchParams;
  const tz = salon.timezone;
  const seeAll = can(user.role, "expenses.view");
  const p = periodFromParams(sp, tz, seeAll ? "month" : "today");
  const categoryId = param(sp, "categorie");
  const page = Number(param(sp, "page") ?? 1) || 1;
  const scope = { salonId: salon.id, tz };

  const [categories, result, cash, byCategory, current, previous, products] = await Promise.all([
    listExpenseCategories(salon.id),
    listExpenses(salon.id, {
      from: p.fromYmd,
      to: p.toYmdExclusive,
      categoryId: categoryId && /^[0-9a-f-]{36}$/.test(categoryId) ? categoryId : undefined,
      page,
      // Un caissier ne voit que ses propres saisies.
      createdById: seeAll ? undefined : user.id,
    }),
    getCurrentCash(scope),
    seeAll ? getExpensesByCategory(scope, p.range) : Promise.resolve([]),
    seeAll ? getSummary(scope, p.range) : Promise.resolve(null),
    seeAll ? getSummary(scope, p.previous) : Promise.resolve(null),
    listProducts(salon.id),
  ]);
  const canDelete = can(user.role, "expenses.delete");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker="Charges"
        title="Dépenses"
        description={seeAll ? "Toutes les sorties d'argent du salon." : "Vos dépenses payées depuis la caisse."}
        actions={
          <NewExpenseButton
            categories={categories.map((c) => ({ id: c.id, name: c.name, code: c.code }))}
            products={products.map((p) => ({ id: p.id, name: p.name, stockQuantity: p.stockQuantity }))}
            today={toYmd(new Date(), tz)}
            cashierMode={!seeAll}
            registerOpen={!!cash}
            drawerCash={cash?.expected}
          />
        }
      />
      <PeriodFilter value={p.period} from={p.from} to={p.to} />

      {seeAll && current && previous && (
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_1.4fr] md:items-start">
          <StatCard
            label="Total des dépenses"
            value={<Money amount={current.expenses} currency={salon.currency} />}
            hint={
              <Trend current={current.expenses} previous={previous.expenses} invert label="vs période précédente" />
            }
          />
          <StatCard
            label="Part du chiffre d'affaires"
            value={
              <span className="font-extrabold">
                {current.revenue > 0 ? `${Math.round((current.expenses / current.revenue) * 100)} %` : "—"}
              </span>
            }
            hint={
              <span className="text-muted-foreground text-xs">
                CA : {formatNumber(current.revenue)} {salon.currency}
              </span>
            }
          />
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Par catégorie</CardTitle>
            </CardHeader>
            <CardContent>
              <BarList
                currency={salon.currency}
                empty="Aucune dépense sur la période."
                items={byCategory
                  .slice(0, 5)
                  .map((e) => ({ label: e.category, value: e.amount, color: "var(--chart-4)" }))}
              />
            </CardContent>
          </Card>
        </div>
      )}

      <FilterBar
        selects={[
          {
            name: "categorie",
            placeholder: "Toutes les catégories",
            options: categories.map((c) => ({ value: c.id, label: c.name })),
          },
        ]}
      />

      <Card>
        <CardContent className="p-0 sm:p-0">
          {result.rows.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="Aucune dépense"
              description="Les dépenses enregistrées sur la période apparaîtront ici."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Dépense</TableHead>
                  <TableHead className="hidden md:table-cell">Paiement</TableHead>
                  <TableHead className="hidden lg:table-cell">Saisie par</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  {canDelete && <TableHead className="w-10" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell>
                      <div className="font-bold">{x.categoryName}</div>
                      <div className="text-muted-foreground text-sm">
                        {formatDate(`${x.date}T12:00:00`, "d MMM yyyy")}
                        {x.description && <> · {x.description}</>}
                      </div>
                      {x.stock.length > 0 && (
                        <Link
                          href="/stock?onglet=mouvements"
                          className="text-brand mt-1 mr-3 inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                          data-testid="expense-stock"
                        >
                          <Package className="size-3" /> Entré en stock :{" "}
                          {x.stock.map((m) => `${m.productName} × ${m.quantity}`).join(", ")}
                        </Link>
                      )}
                      {x.attachmentId && (
                        <a
                          href={`/api/files/${x.attachmentId}`}
                          target="_blank"
                          rel="noopener"
                          className="text-brand mt-1 inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                        >
                          <Paperclip className="size-3" /> Justificatif
                        </a>
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {EXPENSE_PAYMENT_METHOD_LABELS[x.paymentMethod]}
                      {x.paidFromRegister ? (
                        <Badge variant="outline" className="ml-2">
                          Caisse
                        </Badge>
                      ) : (
                        x.paymentMethod === "CASH" && (
                          <Badge variant="outline" className="ml-2" data-testid="expense-reserve">
                            Réserve
                          </Badge>
                        )
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden text-sm lg:table-cell">
                      {x.userName ?? "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Money amount={x.amount} currency={salon.currency} />
                    </TableCell>
                    {canDelete && (
                      <TableCell>
                        <DeleteExpenseButton
                          id={x.id}
                          label={`${x.categoryName} · ${formatNumber(x.amount)} ${salon.currency}`}
                        />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-muted-foreground text-sm">
          {result.total} dépense(s) · total{" "}
          <span className="text-foreground font-bold">
            {formatNumber(result.sum)} {salon.currency}
          </span>
        </span>
        <Pagination
          page={result.page}
          pageCount={result.pageCount}
          basePath="/depenses"
          searchParams={{ period: p.period, from: p.from, to: p.to, categorie: categoryId }}
        />
      </div>
    </div>
  );
}
