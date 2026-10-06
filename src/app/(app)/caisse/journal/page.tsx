import { ArrowLeft, History, ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DigitalPaymentsList, PaymentTotals } from "@/components/cash/register-payments";
import { MovementsTable, RegisterSummary } from "@/components/cash/register-summary";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can } from "@/lib/domain/permissions";
import { formatDate, formatNumber } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { db } from "@/server/db";
import { getRegisterPayments, getTipsAndGifts } from "@/server/queries/analytics";
import { getOpenRegisterRow, getRegisterDetail, listRegisters } from "@/server/services/cash";

export const metadata: Metadata = { title: "Journal de caisse" };

export default async function CashJournalPage() {
  const { user, salon } = await requirePageAuth(["cash.operate"]);
  const scope = { db, salonId: salon.id };
  const open = await getOpenRegisterRow(scope);
  const [detail, extras, payments, history] = await Promise.all([
    open ? getRegisterDetail(scope, open.id) : null,
    open ? getTipsAndGifts(scope, { cashRegisterId: open.id }) : null,
    open ? getRegisterPayments(scope, open.id) : null,
    can(user.role, "cash.history") ? listRegisters(scope, 30) : Promise.resolve([]),
  ]);
  const tz = salon.timezone;
  const currency = salon.currency;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Tiroir-caisse"
        title="Journal de caisse"
        description="Mouvements d'espèces de la journée et historique des fermetures avec leurs écarts."
        actions={
          <Button asChild variant="outline">
            <Link href="/caisse">
              <ArrowLeft /> Retour à la caisse
            </Link>
          </Button>
        }
      />

      {detail ? (
        <>
          <section className="rounded-asym bg-primary text-primary-foreground p-6 sm:p-8">
            <div className="text-[10px] font-bold tracking-[0.18em] text-white/55 uppercase">
              Caisse ouverte depuis {formatDate(detail.openedAt, "HH:mm", tz)} par {detail.openedByName}
            </div>
            <div className="mt-2 text-xs font-semibold text-white/55">Montant théorique dans le tiroir</div>
            <div
              className="tabular mt-1 text-[46px] leading-none font-extrabold tracking-[-0.04em]"
              data-testid="expected-cash"
            >
              {formatNumber(detail.expected)} <span className="text-xl text-white/55">{currency}</span>
            </div>
          </section>
          <RegisterSummary detail={detail} extras={extras} currency={currency} />
          {payments && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Encaissements par moyen de paiement</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <PaymentTotals data={payments} currency={currency} />
                <DigitalPaymentsList data={payments} tz={tz} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Mouvements de la session</CardTitle>
            </CardHeader>
            <CardContent>
              <MovementsTable detail={detail} tz={tz} />
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <EmptyState
            icon={ShoppingBag}
            title="La caisse est fermée"
            description="Ouvrez la caisse en saisissant le fond initial pour commencer à encaisser."
            action={
              <Button asChild variant="brand" size="lg">
                <Link href="/caisse">Ouvrir la caisse</Link>
              </Button>
            }
          />
        </Card>
      )}

      {can(user.role, "cash.history") && (
        <Card>
          <CardHeader>
            <div className="kicker">Historique</div>
            <CardTitle className="text-lg">Sessions de caisse</CardTitle>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <EmptyState icon={History} title="Aucune session" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead className="hidden md:table-cell">Ouverte par</TableHead>
                    <TableHead className="text-right">Théorique</TableHead>
                    <TableHead className="text-right">Compté</TableHead>
                    <TableHead className="text-right">Écart</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Link href={`/caisse/journal/${r.id}`} className="font-semibold capitalize hover:underline">
                          {formatDate(r.openedAt, "EEE d MMM", tz)}
                        </Link>
                        <div className="text-muted-foreground text-xs">
                          {formatDate(r.openedAt, "HH:mm", tz)} –{" "}
                          {r.closedAt ? formatDate(r.closedAt, "HH:mm", tz) : "en cours"}
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{r.openedByName}</TableCell>
                      <TableCell className="text-right">
                        {r.expectedAmount !== null ? <Money amount={r.expectedAmount} currency="" /> : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        {r.countedAmount !== null ? <Money amount={r.countedAmount} currency="" /> : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        {r.status === "OPEN" ? (
                          <Badge variant="brand">Ouverte</Badge>
                        ) : (
                          <Badge
                            variant={r.variance === 0 ? "success" : (r.variance ?? 0) < 0 ? "destructive" : "warning"}
                            title={r.closingNote ?? undefined}
                          >
                            {(r.variance ?? 0) > 0 ? "+" : ""}
                            {formatNumber(r.variance ?? 0)}
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
