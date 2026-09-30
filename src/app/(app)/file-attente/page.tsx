import type { Metadata } from "next";
import { QueueBoard } from "@/components/queue/queue-board";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { requirePageAuth } from "@/server/auth/guard";
import { listQueue } from "@/server/queries/queue";
import { getPosCatalog } from "@/server/queries/records";

export const metadata: Metadata = { title: "File d'attente" };

export default async function QueuePage() {
  const { user, salon } = await requirePageAuth(["queue.manage"]);
  const [queue, catalog] = await Promise.all([
    listQueue(salon.id, toYmd(new Date(), salon.timezone)),
    getPosCatalog(salon.id),
  ]);
  return (
    <QueueBoard
      tickets={queue.tickets.map((t) => ({ ...t, calledAt: t.calledAt?.toISOString() ?? null }))}
      barbers={queue.barbers}
      services={catalog.services.map((s) => ({ id: s.id, name: s.name }))}
      canCheckout={can(user.role, "pos.use")}
    />
  );
}
