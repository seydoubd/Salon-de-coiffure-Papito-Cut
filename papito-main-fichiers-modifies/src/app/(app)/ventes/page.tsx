import { Hourglass, Receipt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { PeriodFilter } from "@/components/shared/period-filter";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  SALE_STATUS_LABELS,
  SALE_STATUSES,
  type PaymentMethod,
  type SaleStatus,
} from "@/lib/domain/constants";
import { can } from "@/lib/domain/permissions";
import { formatDate, formatNumber, formatSaleNumber } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { param, periodFromParams } from "@/server/period";
import { getPosCatalog, getUnpaidSummary, listSales } from "@/server/queries/records";

export const metadata: Metadata = { title: "Transactions" };

const statusVariant = {
  COMPLETED: "success",
  PARTIALLY_REFUNDED: "warning",
  REFUNDED: "warning",
  CANCELLED: "destructive",
} as const;

export default async function SalesPage({ searchParams }: PageProps<"/ventes">) {
  const { user, salon } = await requirePageAuth(["sales.view", "sales.viewOwn"]);
  const sp = await searchParams;
  const tz = salon.timezone;
  const p = periodFromParams(sp, tz, "month");
  const ownOnly = !can(user.role, "sales.view");
  const method = param(sp, "method");
  const status = param(sp, "status");
  const place = param(sp, "lieu");
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);
  const unpaid = status === "UNPAID";
  const [result, catalog, unpaidSummary] = await Promise.all([
    listSales(salon.id, {
      range: p.range,
      q: param(sp, "q"),
      employeeId: ownOnly ? (user.employeeId ?? "00000000-0000-0000-0000-000000000000") : uuid(param(sp, "employee")),
      serviceId: uuid(param(sp, "service")),
      customerId: uuid(param(sp, "customer")),
      method: (PAYMENT_METHODS as readonly string[]).includes(method ?? "") ? (method as PaymentMethod) : undefined,
      status: (SALE_STATUSES as readonly string[]).includes(status ?? "") ? (status as SaleStatus) : undefined,
      place: place === "salon" || place === "domicile" ? place : undefined,
      unpaid,
      page: Number(param(sp, "page") ?? 1) || 1,
    }),
    getPosCatalog(salon.id),
    ownOnly ? Promise.resolve(null) : getUnpaidSummary(salon.id),
  ]);
  const flatParams = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker="Historique"
        title={ownOnly ? "Mes prestations" : "Transactions"}
        description={
          <>
            {formatNumber(result.total)} vente(s) ·{" "}
            <Money amount={result.sum} currency={salon.currency} className="not-italic" /> encaissés (net)
          </>
        }
      />
      {unpaidSummary && unpaidSummary.count > 0 && !unpaid && (
        <Link
          href="/ventes?status=UNPAID"
          className="bg-warning-soft text-warning flex items-center gap-3 rounded-[10px] px-4 py-3 text-[15px] font-semibold"
          data-testid="unpaid-banner"
        >
          <Hourglass className="size-5 shrink-0" />
          <span className="flex-1">
            {formatNumber(unpaidSummary.count)} vente(s) en attente de paiement — reste{" "}
            <Money amount={unpaidSummary.due} currency={salon.currency} />
          </span>
          <span className="underline underline-offset-2">Voir</span>
        </Link>
      )}
      {unpaid ? (
        <p className="text-muted-foreground text-sm">
          Ventes « payer plus tard » non soldées, toutes dates. Ouvrez une vente pour encaisser le reste.
        </p>
      ) : (
        <PeriodFilter value={p.period} from={p.from} to={p.to} />
      )}
      <FilterBar
        searchPlaceholder="Client, téléphone ou n° de vente…"
        selects={[
          ...(ownOnly
            ? []
            : [
                {
                  name: "employee",
                  placeholder: "Tous les coiffeurs",
                  options: catalog.employees.map((e) => ({ value: e.id, label: e.firstName })),
                },
              ]),
          {
            name: "service",
            placeholder: "Toutes les prestations",
            options: catalog.services.map((s) => ({ value: s.id, label: s.name })),
          },
          {
            name: "method",
            placeholder: "Tous les paiements",
            options: PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] })),
          },
          {
            name: "lieu",
            placeholder: "Salon et domicile",
            options: [
              { value: "salon", label: "Au salon" },
              { value: "domicile", label: "À domicile" },
            ],
          },
          {
            name: "status",
            placeholder: "Tous les statuts",
            options: [
              { value: "UNPAID", label: "En attente de paiement" },
              ...SALE_STATUSES.map((s) => ({ value: s, label: SALE_STATUS_LABELS[s] })),
            ],
          },
        ]}
      />
      <Card>
        <CardContent className="p-0 sm:p-0">
          {result.rows.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="Aucune transaction"
              description="Aucune vente ne correspond à ces critères."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead className="hidden lg:table-cell">Prestations</TableHead>
                  <TableHead className="hidden md:table-cell">Paiement</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((s) => (
                  <TableRow key={s.id} className="relative">
                    <TableCell>
                      <Link href={`/ventes/${s.id}`} className="font-bold after:absolute after:inset-0">
                        {formatDate(s.createdAt, "d MMM", tz)}
                      </Link>
                      <div className="tabular text-muted-foreground text-xs">
                        {formatDate(s.createdAt, "HH:mm", tz)} · {formatSaleNumber(s.number)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold">
                        {s.customerName ?? "Client de passage"}
                        {s.atHome && (
                          <Badge variant="outline" className="ml-2 align-middle">
                            À domicile
                          </Badge>
                        )}
                      </div>
                      <div className="text-muted-foreground max-w-[12rem] truncate text-xs lg:hidden">
                        {s.items.map((i) => i.name).join(" + ")}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[22rem] lg:table-cell">
                      <div className="truncate">{s.items.map((i) => i.name).join(" + ")}</div>
                      <div className="text-muted-foreground truncate text-xs italic">
                        {[...new Set(s.items.map((i) => i.employeeName).filter(Boolean))].join(" / ")}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {s.methods.map((m) => PAYMENT_METHOD_LABELS[m]).join(" + ")}
                    </TableCell>
                    <TableCell className="text-right">
                      <Money
                        amount={s.total}
                        currency=""
                        className={s.status === "CANCELLED" ? "line-through opacity-50" : ""}
                      />
                      {s.status !== "CANCELLED" && s.amountDue > 0 ? (
                        <div className="mt-1">
                          <Badge variant="warning">Reste {formatNumber(s.amountDue)}</Badge>
                        </div>
                      ) : (
                        s.status !== "COMPLETED" && (
                          <div className="mt-1">
                            <Badge variant={statusVariant[s.status]}>{SALE_STATUS_LABELS[s.status]}</Badge>
                          </div>
                        )
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Pagination page={result.page} pageCount={result.pageCount} searchParams={flatParams} basePath="/ventes" />
    </div>
  );
}
