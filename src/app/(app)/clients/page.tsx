import { Ticket, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NewCustomerButton } from "@/components/customers/customer-dialogs";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can } from "@/lib/domain/permissions";
import { formatDate, formatNumber, formatPhone, fullName, initials } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { customersWithActiveCards } from "@/server/queries/cards";
import { listCustomers } from "@/server/queries/records";

export const metadata: Metadata = { title: "Clients" };

export default async function CustomersPage({ searchParams }: PageProps<"/clients">) {
  const { user, salon } = await requirePageAuth(["customers.view"]);
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const page = Number(param(sp, "page") ?? 1) || 1;
  const result = await listCustomers(salon.id, q, page);
  const cardSessions = await customersWithActiveCards(
    salon.id,
    result.rows.map((c) => c.id),
  );
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker="Mini CRM"
        title="Clients"
        description={`${formatNumber(result.total)} fiche(s) cliente`}
        actions={can(user.role, "customers.manage") ? <NewCustomerButton /> : null}
      />
      <FilterBar searchPlaceholder="Nom ou téléphone…" />
      <Card>
        <CardContent className="p-0 sm:p-0">
          {result.rows.length === 0 ? (
            <EmptyState
              icon={Users}
              title={q ? "Aucune cliente trouvée" : "Aucune cliente pour le moment"}
              description={
                q ? "Essayez un autre nom ou numéro." : "Les clientes créées depuis la caisse apparaîtront ici."
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead className="hidden sm:table-cell">Dernière visite</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Visites</TableHead>
                  <TableHead className="text-right">Total dépensé</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((c) => (
                  <TableRow key={c.id} className="relative">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <span className="bg-brand-soft text-brand-deep grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold">
                          {initials(fullName(c))}
                        </span>
                        <div className="min-w-0">
                          <Link href={`/clients/${c.id}`} className="font-bold after:absolute after:inset-0">
                            {fullName(c)}
                          </Link>
                          <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
                            {formatPhone(c.phone) || "—"}
                            {cardSessions.has(c.id) && (
                              <Badge variant="brand">
                                <Ticket /> {cardSessions.get(c.id)} séance(s)
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {c.lastVisitAt ? (
                        formatDate(c.lastVisitAt, "d MMM yyyy", salon.timezone)
                      ) : (
                        <span className="text-muted-foreground">Jamais</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right font-semibold md:table-cell">{c.visits}</TableCell>
                    <TableCell className="text-right">
                      <Money amount={c.spent} currency={salon.currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Pagination page={result.page} pageCount={result.pageCount} searchParams={{ q }} basePath="/clients" />
    </div>
  );
}
