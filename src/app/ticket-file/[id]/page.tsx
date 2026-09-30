import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintActions } from "@/components/printing/print-actions";
import { ReceiptView } from "@/components/printing/receipt-view";
import { formatWait } from "@/lib/domain/queue";
import { buildQueueTicket } from "@/lib/printing/receipt";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { listQueue } from "@/server/queries/queue";
import { getSalonProfile } from "@/server/queries/records";
import { db } from "@/server/db";
import { getTicket } from "@/server/services/queue";

export const metadata: Metadata = { title: "Ticket d'attente" };

/** Ticket de file d'attente imprimable sur l'imprimante thermique. */
export default async function QueueTicketPage({ params, searchParams }: PageProps<"/ticket-file/[id]">) {
  const { salon } = await requirePageAuth(["queue.manage"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const ticket = await getTicket({ db, salonId: salon.id }, id).catch(() => null);
  if (!ticket) notFound();
  const [info, queue] = await Promise.all([getSalonProfile(salon.id), listQueue(salon.id, ticket.day)]);
  const row = queue.tickets.find((t) => t.id === id);
  if (!info || !row) notFound();
  const ahead = queue.tickets.filter((t) => t.status === "WAITING" && t.number < ticket.number).length;

  const receipt = buildQueueTicket({
    width: info.settings.receiptWidth,
    salon: { name: info.name, timezone: salon.timezone, logoFileId: info.logoFileId },
    ticket: {
      number: ticket.number,
      createdAt: ticket.createdAt,
      customerName: ticket.customerName,
      serviceName: row.serviceName,
      preferredName: row.preferredName,
    },
    ahead,
    waitLabel: row.status === "WAITING" && row.waitMinutes !== null ? formatWait(row.waitMinutes) : null,
  });

  return (
    <div className="bg-muted min-h-dvh py-6 print:bg-white print:py-0">
      <PrintActions receipt={receipt} autoPrint={param(await searchParams, "print") === "1"} />
      <ReceiptView receipt={receipt} />
    </div>
  );
}
