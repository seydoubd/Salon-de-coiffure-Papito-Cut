import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintActions } from "@/components/printing/print-actions";
import { ReceiptView } from "@/components/printing/receipt-view";
import { fullName } from "@/lib/format";
import { buildPayslip } from "@/lib/printing/receipt";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { getPayout } from "@/server/queries/payroll";
import { getSalonProfile } from "@/server/queries/records";

export const metadata: Metadata = { title: "Reçu de paie" };

/** Reçu de paie imprimable sur l'imprimante de caisse. */
export default async function PayslipPage({ params, searchParams }: PageProps<"/paie/[id]">) {
  const { salon } = await requirePageAuth(["commissions.pay"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [row, info] = await Promise.all([getPayout(salon.id, id), getSalonProfile(salon.id)]);
  if (!row || !info) notFound();

  const receipt = buildPayslip({
    width: info.settings.receiptWidth,
    salon: { name: info.name, currency: salon.currency, timezone: salon.timezone, logoFileId: info.logoFileId },
    employeeName: fullName(row.employee),
    paidBy: row.paidBy,
    payout: row.payout,
    advances: row.advances,
  });

  return (
    <div className="bg-muted min-h-dvh py-6 print:bg-white print:py-0">
      <PrintActions receipt={receipt} autoPrint={param(await searchParams, "print") === "1"} />
      <ReceiptView receipt={receipt} />
    </div>
  );
}
