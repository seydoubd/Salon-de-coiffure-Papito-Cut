import { History, ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CashMovementButton, CloseRegisterButton } from "@/components/cash/cash-actions";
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
import { salons } from "@/server/db/schema";
import { getOpenRegisterRow, getRegisterDetail, listRegisters } from "@/server/services/cash";
import { eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Caisse physique" };

export default async function CashJournalPage() {
  const { user, salon } = await requirePageAuth(["cash.operate"]);
  const scope = { db, salonId: salon.id };
  const open = await getOpenRegisterRow(scope);
  const [detail, history, [settings]] = await Promise.all([
    open ? getRegisterDetail(scope, open.id) : null,
    can(user.role, "cash.history") ? listRegisters(scope, 30) : Promise.resolve([]),
    db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, salon.id)),
  ]);
  const tz = salon.timezone;
  const currency = salon.currency;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Tiroir-caisse"
        title="Caisse physique"
        description="Ouverture, mouvements d'espèces et fermeture avec contrôle d'écart."
        actions={
          detail ? (
            <>
              <CashMovementButton type="IN" currency={currency} />
              <CashMovementButton type="OUT" currency={currency} />
              <CloseRegisterButton
                expected={detail.expected}
                currency={currency}
                noteRequired={settings.settings.varianceNoteRequiredFor.includes(user.role)}
              />
            </>
          ) : null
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
          <RegisterSummary detail={detail} currency={currency} />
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
