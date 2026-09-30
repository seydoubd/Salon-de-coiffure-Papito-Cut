import { FileSpreadsheet, FileText, FileDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ReportTableView } from "@/components/reports/report-table-view";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodFilter } from "@/components/shared/period-filter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isReportKind, REPORT_KINDS, REPORT_LABELS, type ReportKind } from "@/lib/reports/table";
import { cn } from "@/lib/utils";
import { requirePageAuth } from "@/server/auth/guard";
import { param, periodFromParams } from "@/server/period";
import { buildReport } from "@/server/queries/reports";

export const metadata: Metadata = { title: "Rapports" };

const DESCRIPTIONS: Record<ReportKind, string> = {
  synthese: "Compte de résultat et indicateurs clés de la période.",
  ventes: "Toutes les transactions, y compris annulées et remboursées.",
  prestations: "Quantités et chiffre d'affaires par prestation.",
  coiffeurs: "CA généré et commissions par coiffeur.",
  paiements: "Montants encaissés par moyen de paiement.",
  clients: "Nouveaux clients, fidélité et meilleurs clients.",
  depenses: "Détail des dépenses de la période.",
  forfaits: "Forfaits vendus, séances utilisées et séances dues.",
  produits: "Produits vendus, coût d'achat, marge et valeur du stock.",
};

export default async function ReportsPage({ searchParams }: PageProps<"/rapports">) {
  const { salon } = await requirePageAuth(["reports.view"]);
  const sp = await searchParams;
  const tz = salon.timezone;
  const p = periodFromParams(sp, tz, "month");
  const raw = param(sp, "rapport");
  const kind: ReportKind = isReportKind(raw) ? raw : "synthese";
  const table = await buildReport(kind, {
    salonId: salon.id,
    tz,
    range: p.range,
    fromYmd: p.fromYmd,
    toYmdExclusive: p.toYmdExclusive,
  });

  const periodQs = new URLSearchParams({
    period: p.period,
    ...(p.from ? { from: p.from } : {}),
    ...(p.to ? { to: p.to } : {}),
  });
  const link = (k: ReportKind) => `/rapports?${new URLSearchParams({ ...Object.fromEntries(periodQs), rapport: k })}`;
  const download = (k: string, format: string) =>
    `/api/exports?${new URLSearchParams({ ...Object.fromEntries(periodQs), rapport: k, format })}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker="Analyse"
        title="Rapports"
        description="Consultez et exportez l'activité du salon en CSV, Excel ou PDF."
        className="mb-0 sm:mb-0"
        actions={
          <>
            <Button asChild variant="outline">
              <a href={download("complet", "pdf")}>
                <FileText /> Rapport complet PDF
              </a>
            </Button>
            <Button asChild variant="brand">
              <a href={download("complet", "xlsx")}>
                <FileSpreadsheet /> Rapport complet Excel
              </a>
            </Button>
          </>
        }
      />
      <PeriodFilter value={p.period} from={p.from} to={p.to} />

      <nav className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Rapports">
        {REPORT_KINDS.map((k) => (
          <Link
            key={k}
            href={link(k)}
            scroll={false}
            className={cn(
              "rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
              k === kind ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted",
            )}
          >
            {REPORT_LABELS[k]}
          </Link>
        ))}
      </nav>

      <Card className="min-w-0">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>{REPORT_LABELS[kind]}</CardTitle>
            <CardDescription>{DESCRIPTIONS[kind]}</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["csv", "CSV", FileDown],
                ["xlsx", "Excel", FileSpreadsheet],
                ["pdf", "PDF", FileText],
              ] as const
            ).map(([format, label, Icon]) => (
              <Button key={format} asChild variant="outline" size="sm">
                <a href={download(kind, format)}>
                  <Icon /> {label}
                </a>
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <ReportTableView table={table} />
        </CardContent>
      </Card>
    </div>
  );
}
