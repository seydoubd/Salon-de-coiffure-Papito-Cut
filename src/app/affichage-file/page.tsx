import type { Metadata } from "next";
import { QueueDisplay } from "@/components/queue/queue-display";
import { toYmd } from "@/lib/domain/dates";
import { requirePageAuth } from "@/server/auth/guard";
import { listQueue } from "@/server/queries/queue";

export const metadata: Metadata = { title: "Écran de la file d'attente" };

/** Écran plein écran pour une TV ou une tablette dans la salle d'attente. */
export default async function QueueDisplayPage() {
  const { salon } = await requirePageAuth(["queue.manage"]);
  const queue = await listQueue(salon.id, toYmd(new Date(), salon.timezone));
  const inProgress = queue.tickets
    .filter((t) => t.status === "IN_PROGRESS")
    .sort((a, b) => (b.calledAt?.getTime() ?? 0) - (a.calledAt?.getTime() ?? 0));
  return (
    <QueueDisplay
      salonName={salon.name}
      called={inProgress.map((t) => ({ id: t.id, number: t.number, barber: t.employeeName }))}
      next={queue.tickets
        .filter((t) => t.status === "WAITING")
        .slice(0, 8)
        .map((t) => ({ id: t.id, number: t.number, wait: t.waitMinutes }))}
    />
  );
}
