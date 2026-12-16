import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintActions } from "@/components/printing/print-actions";
import { ReceiptView } from "@/components/printing/receipt-view";
import { buildReceipt } from "@/lib/printing/receipt";
import { appBaseUrl, cardUrl, loyaltyUrl } from "@/server/app-url";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { getReceiptLoyalty } from "@/server/queries/loyalty";
import { getSaleDetail, getSalonProfile } from "@/server/queries/records";

export const metadata: Metadata = { title: "Reçu" };

/** Ticket de caisse imprimable (58 ou 80 mm selon les paramètres du salon). */
export default async function ReceiptPage({ params, searchParams }: PageProps<"/recu/[id]">) {
  const { salon } = await requirePageAuth(["sales.view", "pos.use"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [sale, info] = await Promise.all([getSaleDetail(salon.id, id), getSalonProfile(salon.id)]);
  if (!sale || !info) notFound();

  const base = await appBaseUrl();
  const loyalty = await getReceiptLoyalty(salon.id, sale.customerId);
  const receipt = buildReceipt({
    width: info.settings.receiptWidth,
    salon: {
      name: info.name,
      address: info.address,
      phone: info.phone,
      currency: salon.currency,
      timezone: salon.timezone,
      footer: info.settings.receiptFooter,
      logoFileId: info.logoFileId,
    },
    sale: {
      ...sale,
      cards: sale.cards.map((c) => ({ ...c, url: cardUrl(base, c.shareToken) })),
      loyalty: loyalty
        ? {
            stamps: loyalty.stamps,
            target: loyalty.target,
            rewards: loyalty.rewards,
            url: loyaltyUrl(base, loyalty.token),
          }
        : null,
    },
  });

  return (
    <div className="bg-muted min-h-dvh py-6 print:bg-white print:py-0">
      <PrintActions receipt={receipt} autoPrint={param(await searchParams, "print") === "1"} />
      <ReceiptView receipt={receipt} />
    </div>
  );
}
