import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PAYMENT_METHOD_LABELS, SALE_STATUS_LABELS } from "@/lib/domain/constants";
import { formatDate, formatNumber, formatSaleNumber } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { db } from "@/server/db";
import { salons } from "@/server/db/schema";
import { param } from "@/server/period";
import { getSaleDetail } from "@/server/queries/records";
import { AutoPrint } from "./auto-print";

export const metadata: Metadata = { title: "Reçu" };

/** Reçu imprimable (format ticket 80 mm). */
export default async function ReceiptPage({ params, searchParams }: PageProps<"/recu/[id]">) {
  const { salon } = await requirePageAuth(["sales.view", "pos.use"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [sale, [info]] = await Promise.all([getSaleDetail(salon.id, id), db.select().from(salons).where(eq(salons.id, salon.id))]);
  if (!sale) notFound();
  const tz = salon.timezone;
  const c = salon.currency;
  const pays = sale.payments.filter((p) => p.kind === "PAYMENT");
  const refunds = sale.payments.filter((p) => p.kind === "REFUND");
  const Row = ({ l, r, bold }: { l: React.ReactNode; r: React.ReactNode; bold?: boolean }) => (
    <div className={`flex justify-between gap-2 ${bold ? "font-extrabold" : ""}`}>
      <span>{l}</span>
      <span className="tabular whitespace-nowrap">{r}</span>
    </div>
  );
  return (
    <div className="min-h-dvh bg-muted py-6 print:bg-white print:py-0">
      <AutoPrint enabled={param(await searchParams, "print") === "1"} />
      <article className="mx-auto w-[80mm] bg-white p-4 font-mono text-[12px] leading-snug text-black shadow print:shadow-none">
        <header className="text-center">
          {info.logoFileId && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/${info.logoFileId}`} alt="" className="mx-auto mb-2 max-h-16" />
          )}
          <div className="font-sans text-base font-extrabold">{info.name}</div>
          {info.address && <div>{info.address}</div>}
          {info.phone && <div>Tél. {info.phone}</div>}
        </header>
        <hr className="my-2 border-dashed border-black" />
        <Row l="Reçu" r={formatSaleNumber(sale.number)} />
        <Row l="Date" r={formatDate(sale.createdAt, "dd/MM/yyyy HH:mm", tz)} />
        <Row l="Caisse" r={sale.cashierName} />
        {sale.customerName && <Row l="Cliente" r={sale.customerName} />}
        {sale.status !== "COMPLETED" && <div className="mt-1 text-center font-bold uppercase">*** {SALE_STATUS_LABELS[sale.status]} ***</div>}
        <hr className="my-2 border-dashed border-black" />
        {sale.items.map((i) => (
          <div key={i.id} className="mb-1.5">
            <Row l={`${i.quantity > 1 ? `${i.quantity} × ` : ""}${i.name}`} r={formatNumber(i.lineSubtotal)} />
            {i.employeeName && <div className="text-[11px]">  par {i.employeeName}</div>}
          </div>
        ))}
        <hr className="my-2 border-dashed border-black" />
        <Row l="Sous-total" r={formatNumber(sale.subtotal)} />
        {sale.discountAmount > 0 && <Row l="Réduction" r={`-${formatNumber(sale.discountAmount)}`} />}
        <div className="my-1 text-[14px]">
          <Row l="TOTAL" r={`${formatNumber(sale.total)} ${c}`} bold />
        </div>
        {pays.map((p) => (
          <div key={p.id}>
            <Row l={PAYMENT_METHOD_LABELS[p.method]} r={formatNumber(p.amount)} />
            {p.amountReceived !== null && p.changeGiven > 0 && (
              <>
                <Row l="  Reçu" r={formatNumber(p.amountReceived)} />
                <Row l="  Rendu" r={formatNumber(p.changeGiven)} />
              </>
            )}
            {p.reference && <div className="text-[11px]">  Réf. {p.reference}</div>}
          </div>
        ))}
        {refunds.map((p) => (
          <Row key={p.id} l={`Remboursé (${PAYMENT_METHOD_LABELS[p.method]})`} r={formatNumber(p.amount)} />
        ))}
        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">{info.settings.receiptFooter}</p>
      </article>
    </div>
  );
}
