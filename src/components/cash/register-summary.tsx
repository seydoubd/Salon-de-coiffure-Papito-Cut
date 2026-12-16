import { Money } from "@/components/shared/money";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CASH_MOVEMENT_LABELS } from "@/lib/domain/constants";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import type { getRegisterDetail } from "@/server/services/cash";
import Link from "next/link";

type Detail = NonNullable<Awaited<ReturnType<typeof getRegisterDetail>>>;

type Extras = {
  tips: number;
  tipsCount: number;
  giftsValue: number;
  giftsCount: number;
  loyaltyValue: number;
  loyaltyCommissions: number;
  loyaltyCount: number;
} | null;

export function RegisterSummary({ detail, extras, currency }: { detail: Detail; extras?: Extras; currency: string }) {
  const t = detail.byType;
  const rows = [
    { label: "Fond initial", value: detail.openingFloat },
    { label: "Ventes espèces", value: t.SALE ?? 0 },
    { label: "Entrées", value: t.IN ?? 0 },
    { label: "Sorties", value: t.OUT ?? 0 },
    { label: "Dépenses espèces", value: t.EXPENSE ?? 0 },
    { label: "Remboursements / annulations", value: (t.REFUND ?? 0) + (t.CANCELLATION ?? 0) },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {rows.map((r) => (
          <div key={r.label} className="rounded-asym-sm border-border bg-card border p-4">
            <div className="text-muted-foreground text-xs font-semibold">{r.label}</div>
            <Money amount={r.value} currency={currency} className="mt-1 block text-lg" />
          </div>
        ))}
      </div>
      {extras && (extras.tips > 0 || extras.giftsCount > 0 || extras.loyaltyCount > 0) && (
        <div className="grid gap-3 sm:grid-cols-2" data-testid="register-extras">
          {extras.tips > 0 && (
            <div className="rounded-asym-sm border-border bg-card border p-4">
              <div className="text-muted-foreground text-xs font-semibold">
                Bonus des clients pour les coiffeurs ({extras.tipsCount})
              </div>
              <Money amount={extras.tips} currency={currency} className="mt-1 block text-lg" />
              <div className="text-muted-foreground mt-1 text-xs">
                Inclus dans les encaissements, hors chiffre d&apos;affaires. Versés avec la paie.
              </div>
            </div>
          )}
          {extras.giftsCount > 0 && (
            <div className="rounded-asym-sm border-border bg-card border p-4">
              <div className="text-muted-foreground text-xs font-semibold">
                Offerts ({extras.giftsCount}{" "}
                {extras.giftsCount > 1 ? "prestations ou produits" : "prestation ou produit"})
              </div>
              <Money amount={extras.giftsValue} currency={currency} className="mt-1 block text-lg" />
              <div className="text-muted-foreground mt-1 text-xs">Valeur habituelle, encaissée à 0.</div>
            </div>
          )}
          {extras.loyaltyCount > 0 && (
            <div className="rounded-asym-sm border-border bg-card border p-4" data-testid="loyalty-cost">
              <div className="text-muted-foreground text-xs font-semibold">
                Coût de la fidélité ({extras.loyaltyCount} coupe{extras.loyaltyCount > 1 ? "s" : ""} offerte
                {extras.loyaltyCount > 1 ? "s" : ""})
              </div>
              <Money
                amount={extras.loyaltyValue + extras.loyaltyCommissions}
                currency={currency}
                className="mt-1 block text-lg"
              />
              <div className="text-muted-foreground mt-1 text-xs">
                Remises {formatMoney(extras.loyaltyValue, currency)} + commissions des coiffeurs{" "}
                {formatMoney(extras.loyaltyCommissions, currency)}.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MovementsTable({ detail, tz }: { detail: Detail; tz: string }) {
  if (!detail.movements.length)
    return <p className="text-muted-foreground py-8 text-center text-sm">Aucun mouvement pour le moment.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Heure</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Détail</TableHead>
          <TableHead className="hidden sm:table-cell">Par</TableHead>
          <TableHead className="text-right">Montant</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {detail.movements.map((m) => (
          <TableRow key={m.id}>
            <TableCell className="tabular font-semibold">{formatDate(m.createdAt, "HH:mm", tz)}</TableCell>
            <TableCell>
              <Badge variant={m.amount >= 0 ? "success" : "destructive"}>{CASH_MOVEMENT_LABELS[m.type]}</Badge>
            </TableCell>
            <TableCell className="max-w-[16rem] truncate">
              {m.saleId ? (
                <Link href={`/ventes/${m.saleId}`} className="font-semibold hover:underline">
                  {m.description}
                </Link>
              ) : (
                m.description
              )}
            </TableCell>
            <TableCell className="text-muted-foreground hidden sm:table-cell">{m.userName}</TableCell>
            <TableCell className={`tabular text-right font-bold ${m.amount < 0 ? "text-destructive" : ""}`}>
              {m.amount > 0 ? "+" : "−"}
              {formatNumber(Math.abs(m.amount))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
