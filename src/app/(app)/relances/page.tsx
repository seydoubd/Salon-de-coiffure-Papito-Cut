import { BellRing } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { whatsappHref } from "@/components/loyalty/whatsapp";
import { ReminderWhatsAppButton } from "@/components/reminders/reminder-whatsapp-button";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { chooseReminderMessage, fillReminder } from "@/lib/domain/reminders";
import { formatDate, formatNumber, fullName } from "@/lib/format";
import { appBaseUrl, loyaltyUrl } from "@/server/app-url";
import { requirePageAuth } from "@/server/auth/guard";
import { listRemindable } from "@/server/queries/reminders";

export const metadata: Metadata = { title: "À relancer" };

export default async function RemindersPage() {
  const { salon } = await requirePageAuth(["customers.manage"]);
  const [{ rows, total, settings, loyalty }, base] = await Promise.all([listRemindable(salon.id), appBaseUrl()]);
  const day = (d: Date) => formatDate(d, "d MMM yyyy", salon.timezone);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker="Relances"
        title="À relancer"
        description={`${formatNumber(total)} client(s) absent(s) depuis ${settings.delayDays} jours ou plus${
          total > rows.length ? `, les ${rows.length} premiers sont affichés` : ""
        }`}
      />
      <Card>
        <CardContent className="p-0 sm:p-0">
          {rows.length === 0 ? (
            <EmptyState
              icon={BellRing}
              title="Personne à relancer"
              description="Les clients qui ne sont pas revenus apparaîtront ici."
            />
          ) : (
            <ul className="divide-border divide-y">
              {rows.map((c) => {
                const tampons = `${c.progress.stamps}/${loyalty.stampsForReward}`;
                const message = fillReminder(
                  chooseReminderMessage(settings, { loyaltyEnabled: loyalty.enabled, rewards: c.progress.rewards }),
                  {
                    prénom: c.firstName,
                    salon: salon.name,
                    tampons,
                    reste: String(c.progress.toNext),
                    lien: loyaltyUrl(base, c.loyaltyToken),
                  },
                );
                return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5"
                    data-testid="reminder-row"
                  >
                    <div className="min-w-0">
                      <Link href={`/clients/${c.id}`} className="font-bold underline-offset-2 hover:underline">
                        {fullName(c)}
                      </Link>
                      <div className="text-muted-foreground text-sm">
                        Dernière visite le {day(c.lastVisitAt)} · {c.days} jours
                        {c.remindedAt && <> · relancé le {day(c.remindedAt)}</>}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden">
                        {loyalty.enabled && (
                          <Badge variant="brand">{c.progress.rewards > 0 ? "coupe offerte" : tampons}</Badge>
                        )}
                        {!c.marketingConsent && <Badge variant="outline">n&apos;a pas accepté</Badge>}
                      </div>
                    </div>
                    <ReminderWhatsAppButton customerId={c.id} href={whatsappHref(c.phone!, message)} />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
