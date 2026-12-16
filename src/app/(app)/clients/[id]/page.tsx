import { ArrowLeft, CalendarPlus, Phone, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomerCards } from "@/components/cards/customer-cards";
import { LoyaltyPanel } from "@/components/loyalty/loyalty-panel";
import { DeleteCustomerButton, EditCustomerButton } from "@/components/customers/customer-dialogs";
import { Money } from "@/components/shared/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { APPOINTMENT_STATUS_LABELS, SALE_STATUS_LABELS } from "@/lib/domain/constants";
import { can } from "@/lib/domain/permissions";
import { formatDate, formatNumber, formatPhone, fullName } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { appBaseUrl } from "@/server/app-url";
import { getCustomerCards } from "@/server/queries/cards";
import { getCustomerLoyalty } from "@/server/queries/loyalty";
import { getCustomerDetail } from "@/server/queries/records";

export default async function CustomerPage({ params }: PageProps<"/clients/[id]">) {
  const { user, salon } = await requirePageAuth(["customers.view"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [data, cards, loyalty] = await Promise.all([
    getCustomerDetail(salon.id, id),
    getCustomerCards(salon.id, id),
    getCustomerLoyalty(salon.id, id),
  ]);
  if (!data) notFound();
  const { customer: c, stats, favorites, history, upcoming } = data;
  const tz = salon.timezone;
  const currency = salon.currency;
  const base = await appBaseUrl();
  const manage = can(user.role, "customers.manage");

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/clients">
          <ArrowLeft /> Clients
        </Link>
      </Button>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="kicker mb-2">Fiche client</div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-3xl">{fullName(c)}</h1>
          <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px]">
            {c.phone && (
              <a
                href={`tel:${c.phone.replace(/\s/g, "")}`}
                className="text-foreground inline-flex items-center gap-1.5 font-semibold"
              >
                <Phone className="size-4" /> {formatPhone(c.phone)}
              </a>
            )}
            {c.birthDate && <span>Née le {formatDate(c.birthDate, "d MMMM")}</span>}
            <span>Client depuis {formatDate(stats.firstVisit ?? c.createdAt, "MMMM yyyy", tz)}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(user.role, "pos.use") && (
            <Button asChild variant="brand">
              <Link href={`/caisse?client=${c.id}`}>
                <ShoppingBag /> Encaisser
              </Link>
            </Button>
          )}
          {can(user.role, "appointments.manage") && (
            <Button asChild variant="outline">
              <Link href={`/rendez-vous?nouveau=1&client=${c.id}`}>
                <CalendarPlus /> Rendez-vous
              </Link>
            </Button>
          )}
          {manage && (
            <EditCustomerButton
              id={c.id}
              values={{
                firstName: c.firstName,
                lastName: c.lastName,
                phone: c.phone ?? "",
                email: c.email ?? "",
                birthDate: c.birthDate ?? "",
                notes: c.notes ?? "",
                marketingConsent: c.marketingConsent,
              }}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-5">
          <div className="kicker-muted">Visites</div>
          <div className="mt-2 text-[26px] font-extrabold">{formatNumber(stats.visits)}</div>
        </Card>
        <Card className="p-5">
          <div className="kicker-muted">Total dépensé</div>
          <Money amount={stats.spent} currency={currency} className="mt-2 block text-[22px]" />
        </Card>
        <Card className="p-5">
          <div className="kicker-muted">Panier moyen</div>
          <Money amount={stats.averageBasket} currency={currency} className="mt-2 block text-[22px]" />
        </Card>
        <Card className="p-5">
          <div className="kicker-muted">Dernière visite</div>
          <div className="mt-2 text-lg font-extrabold capitalize">
            {c.lastVisitAt ? formatDate(c.lastVisitAt, "d MMM yyyy", tz) : "—"}
          </div>
        </Card>
      </div>

      <CustomerCards
        cards={cards}
        tz={tz}
        currency={currency}
        customerId={c.id}
        canSell={can(user.role, "pos.use")}
        canAdjust={can(user.role, "sales.correct")}
        baseUrl={base}
        customer={{ firstName: c.firstName, phone: c.phone }}
        salonName={salon.name}
      />

      {loyalty && (loyalty.config.enabled || loyalty.entries.length > 0) && (
        <LoyaltyPanel
          customerId={c.id}
          firstName={c.firstName}
          phone={c.phone}
          salonName={salon.name}
          baseUrl={base}
          data={loyalty}
          canAdjust={can(user.role, "loyalty.adjust")}
          canManage={manage}
          tz={tz}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader>
            <div className="kicker">Historique</div>
            <CardTitle className="text-lg">Visites et prestations</CardTitle>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-muted-foreground py-8 text-center text-sm">Aucune visite enregistrée.</p>
            ) : (
              <ol className="flex flex-col">
                {history.map((h) => (
                  <li key={h.id} className="border-border relative border-l-2 pb-5 pl-5 last:pb-0">
                    <span className="border-card bg-brand absolute top-1 -left-[7px] size-3 rounded-full border-2" />
                    <Link href={`/ventes/${h.id}`} className="hover:bg-muted/50 -m-2 block rounded-[10px] p-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-bold capitalize">{formatDate(h.createdAt, "d MMMM yyyy", tz)}</span>
                        <Money
                          amount={h.total - h.refundedAmount}
                          currency={currency}
                          className={h.status === "CANCELLED" ? "line-through opacity-50" : ""}
                        />
                      </div>
                      <div className="text-[15px]">{h.items.map((i) => i.name).join(" + ")}</div>
                      <div className="text-muted-foreground text-sm italic">
                        {[...new Set(h.items.map((i) => i.employeeName).filter(Boolean))].join(" / ")}
                      </div>
                      {h.status !== "COMPLETED" && (
                        <Badge variant="warning" className="mt-1">
                          {SALE_STATUS_LABELS[h.status]}
                        </Badge>
                      )}
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Prestations préférées</CardTitle>
            </CardHeader>
            <CardContent>
              {favorites.length ? (
                <ul className="flex flex-col gap-2">
                  {favorites.map((f, i) => (
                    <li key={f.name} className="flex items-center justify-between text-[15px]">
                      <span className="font-semibold">
                        <span className="text-brand mr-2">{i + 1}.</span>
                        {f.name}
                      </span>
                      <span className="text-muted-foreground">×{f.count}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">Pas encore de préférence.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Prochains rendez-vous</CardTitle>
            </CardHeader>
            <CardContent>
              {upcoming.length ? (
                <ul className="flex flex-col gap-3">
                  {upcoming.map((a) => (
                    <li key={a.id} className="text-[15px]">
                      <div className="font-bold capitalize">{formatDate(a.startsAt, "EEE d MMM 'à' HH:mm", tz)}</div>
                      <div className="text-muted-foreground">
                        {a.serviceName} · {a.employeeName} · {APPOINTMENT_STATUS_LABELS[a.status]}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">Aucun rendez-vous à venir.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Notes</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-[15px] whitespace-pre-line">
                {c.notes || <span className="text-muted-foreground">Aucune note.</span>}
              </p>
              <p className="text-muted-foreground mt-3 text-sm">
                Messages WhatsApp / SMS : {c.marketingConsent ? "accepte" : "n'accepte pas"}
              </p>
            </CardContent>
          </Card>
          {manage && <DeleteCustomerButton id={c.id} name={fullName(c)} />}
        </div>
      </div>
    </div>
  );
}
