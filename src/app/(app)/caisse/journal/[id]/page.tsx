import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DigitalPaymentsList, PaymentTotals } from "@/components/cash/register-payments";
import { MovementsTable, RegisterSummary } from "@/components/cash/register-summary";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { db } from "@/server/db";
import { getRegisterPayments, getTipsAndGifts } from "@/server/queries/analytics";
import { getRegisterDetail } from "@/server/services/cash";

export default async function RegisterDetailPage({ params }: PageProps<"/caisse/journal/[id]">) {
  const { salon } = await requirePageAuth(["cash.history"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const detail = await getRegisterDetail({ db, salonId: salon.id }, id);
  if (!detail) notFound();
  const [extras, payments] = await Promise.all([
    getTipsAndGifts({ db, salonId: salon.id }, { cashRegisterId: id }),
    getRegisterPayments({ db, salonId: salon.id }, id),
  ]);
  const tz = salon.timezone;
  return (
    <div className="flex flex-col gap-6">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/caisse/journal">
          <ArrowLeft /> Journal de caisse
        </Link>
      </Button>
      <PageHeader
        kicker="Session de caisse"
        title={formatDate(detail.openedAt, "EEEE d MMMM yyyy", tz)}
        description={`Ouverte à ${formatDate(detail.openedAt, "HH:mm", tz)} par ${detail.openedByName}${
          detail.closedAt
            ? ` · fermée à ${formatDate(detail.closedAt, "HH:mm", tz)} par ${detail.closedByName ?? "—"}`
            : " · en cours"
        }`}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-5">
          <div className="kicker-muted">Théorique</div>
          <Money
            amount={detail.expectedAmount ?? detail.expected}
            currency={salon.currency}
            className="mt-2 block text-2xl"
          />
        </Card>
        <Card className="p-5">
          <div className="kicker-muted">Compté</div>
          {detail.countedAmount !== null ? (
            <Money amount={detail.countedAmount} currency={salon.currency} className="mt-2 block text-2xl" />
          ) : (
            <p className="mt-2 text-lg font-bold">—</p>
          )}
        </Card>
        <Card className={`p-5 ${detail.variance ? "bg-destructive-soft" : ""}`}>
          <div className="kicker-muted">Écart</div>
          <Money amount={detail.variance ?? 0} currency={salon.currency} className="mt-2 block text-2xl" />
          {detail.closingNote && <p className="mt-2 text-sm italic">« {detail.closingNote} »</p>}
        </Card>
      </div>
      <RegisterSummary detail={detail} extras={extras} currency={salon.currency} />
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Encaissements par moyen de paiement</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <PaymentTotals data={payments} currency={salon.currency} />
          <DigitalPaymentsList data={payments} tz={tz} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Mouvements</CardTitle>
        </CardHeader>
        <CardContent>
          <MovementsTable detail={detail} tz={tz} />
        </CardContent>
      </Card>
    </div>
  );
}
