"use client";
import { CalendarPlus, ChevronLeft, ChevronRight, Clock, House, MessageCircle, Phone, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { PosCustomer, PosEmployee, PosService } from "@/components/pos/use-cart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useServerAction } from "@/hooks/use-server-action";
import { APPOINTMENT_STATUS_LABELS, type AppointmentStatus } from "@/lib/domain/constants";
import { formatDate, formatDuration, formatMoney, formatPhone, formatSaleNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AppointmentInput } from "@/lib/validators/appointments";
import { setAppointmentStatusAction } from "@/server/actions/appointments";
import { AppointmentForm } from "./appointment-form";
import { NEXT_STATUSES, OWN_STATUSES, STATUS_ACTION_LABELS, STATUS_BADGE, isInactive } from "./status";

export type BoardAppointment = {
  id: string;
  startsAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
  notes: string | null;
  atHome: boolean;
  address: string | null;
  saleId: string | null;
  saleNumber: number | null;
  customerId: string | null;
  serviceId: string | null;
  employeeId: string | null;
  customerFirstName: string | null;
  customerLastName: string | null;
  customerPhone: string | null;
  serviceName: string | null;
  servicePrice: number | null;
  employeeName: string | null;
  employeeColor: string | null;
};

type Props = {
  view: "day" | "week";
  date: string;
  today: string;
  days: string[];
  prevDate: string;
  nextDate: string;
  appointments: BoardAppointment[];
  employees: PosEmployee[];
  services: PosService[];
  hours: { start: number; end: number };
  tz: string;
  currency: string;
  salonName: string;
  canManage: boolean;
  canPos: boolean;
  canUpdateOwn: boolean;
  prefill: { customer: PosCustomer | null } | null;
};

const HOUR_PX = 72;

function minutesInTz(d: Date, tz: string) {
  const [h, m] = formatDate(d, "HH:mm", tz).split(":").map(Number);
  return h * 60 + m;
}

function customerLabel(a: BoardAppointment) {
  return [a.customerFirstName, a.customerLastName].filter(Boolean).join(" ") || "Client";
}

export function AppointmentBoard(props: Props) {
  const { view, date, days, appointments, employees, tz, canManage, prefill } = props;
  const router = useRouter();
  const pathname = usePathname();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    values: Partial<AppointmentInput>;
    customer: PosCustomer | null;
    id?: string;
  } | null>(prefill ? { values: { date, time: "10:00" }, customer: prefill.customer } : null);
  const selected = appointments.find((a) => a.id === selectedId) ?? null;

  function go(next: { date?: string; view?: "day" | "week" }) {
    const sp = new URLSearchParams();
    sp.set("date", next.date ?? date);
    sp.set("vue", (next.view ?? view) === "week" ? "semaine" : "jour");
    router.push(`${pathname}?${sp.toString()}`, { scroll: false });
  }

  function openCreate(values: Partial<AppointmentInput> = {}) {
    setDraft({ values: { date, time: "10:00", ...values }, customer: null });
  }

  function closeDraft() {
    setDraft(null);
    if (prefill)
      router.replace(`${pathname}?date=${date}&vue=${view === "week" ? "semaine" : "jour"}`, { scroll: false });
  }

  const title =
    view === "day"
      ? formatDate(`${date}T12:00:00`, "EEEE d MMMM yyyy")
      : `Semaine du ${formatDate(`${days[0]}T12:00:00`, "d MMM")} au ${formatDate(`${days[6]}T12:00:00`, "d MMM yyyy")}`;
  const active = appointments.filter((a) => !isInactive(a.status));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => go({ date: props.prevDate })}
            aria-label="Période précédente"
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            onClick={() => go({ date: props.today })}
            disabled={view === "day" ? date === props.today : days.includes(props.today)}
          >
            Aujourd&apos;hui
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => go({ date: props.nextDate })}
            aria-label="Période suivante"
          >
            <ChevronRight />
          </Button>
          <div className="ml-2 min-w-0">
            <div className="truncate text-[17px] font-extrabold capitalize">{title}</div>
            <div className="text-muted-foreground text-sm">
              {active.length} rendez-vous ·{" "}
              {formatMoney(
                active.reduce((s, a) => s + (a.servicePrice ?? 0), 0),
                props.currency,
              )}{" "}
              prévus
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="border-border bg-card flex rounded-[10px] border p-1" role="tablist">
            {(["day", "week"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => go({ view: v })}
                className={cn(
                  "h-9 rounded-[7px] px-4 text-sm font-bold transition",
                  view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v === "day" ? "Jour" : "Semaine"}
              </button>
            ))}
          </div>
          {canManage && (
            <Button variant="brand" onClick={() => openCreate()}>
              <CalendarPlus /> <span className="hidden sm:inline">Nouveau rendez-vous</span>
              <span className="sm:hidden">Nouveau</span>
            </Button>
          )}
        </div>
      </div>

      {view === "day" ? (
        <>
          <DayGrid {...props} onSelect={setSelectedId} onCreate={canManage ? openCreate : undefined} />
          <AgendaList
            className="md:hidden"
            appointments={appointments}
            tz={tz}
            onSelect={setSelectedId}
            empty="Aucun rendez-vous ce jour."
          />
        </>
      ) : (
        <WeekGrid
          days={days}
          today={props.today}
          appointments={appointments}
          tz={tz}
          onSelect={setSelectedId}
          onDay={(d) => go({ date: d, view: "day" })}
        />
      )}

      {employees.length === 0 && (
        <p className="text-muted-foreground text-sm">Ajoutez des coiffeurs actifs pour planifier des rendez-vous.</p>
      )}

      <AppointmentDetail
        appointment={selected}
        onClose={() => setSelectedId(null)}
        onEdit={(a) => {
          setSelectedId(null);
          setDraft({
            id: a.id,
            customer: a.customerId
              ? {
                  id: a.customerId,
                  firstName: a.customerFirstName ?? "",
                  lastName: a.customerLastName ?? "",
                  phone: a.customerPhone,
                  lastVisitAt: null,
                }
              : null,
            values: {
              customerId: a.customerId ?? "",
              serviceId: a.serviceId ?? "",
              employeeId: a.employeeId ?? "",
              date: formatDate(a.startsAt, "yyyy-MM-dd", tz),
              time: formatDate(a.startsAt, "HH:mm", tz),
              durationMinutes: a.durationMinutes,
              status: a.status,
              notes: a.notes ?? "",
              atHome: a.atHome,
              address: a.address ?? "",
            },
          });
        }}
        {...props}
      />

      <Dialog open={draft !== null} onOpenChange={(v) => !v && closeDraft()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier le rendez-vous" : "Nouveau rendez-vous"}</DialogTitle>
            <DialogDescription>Le créneau est vérifié pour éviter les doubles réservations.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-6">
            {draft && (
              <AppointmentForm
                key={draft.id ?? "new"}
                appointmentId={draft.id}
                defaultValues={draft.values}
                customer={draft.customer}
                services={props.services}
                employees={employees}
                tz={tz}
                onSaved={closeDraft}
              />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ───────────── Vue jour : une colonne par coiffeur ───────────── */

function DayGrid({
  appointments,
  employees,
  hours,
  tz,
  date,
  today,
  onSelect,
  onCreate,
}: Props & { onSelect: (id: string) => void; onCreate?: (v: Partial<AppointmentInput>) => void }) {
  const slots = Array.from({ length: hours.end - hours.start }, (_, i) => hours.start + i);
  const height = slots.length * HOUR_PX;
  // Ligne « maintenant » calculée côté client uniquement (évite un écart d'hydratation).
  const [clock, setNow] = useState<number | null>(null);
  const isToday = date === today;
  useEffect(() => {
    if (!isToday) return;
    const tick = () => setNow(minutesInTz(new Date(), tz));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [isToday, tz]);
  const now = isToday ? clock : null;
  const columns = useMemo(
    () => employees.map((e) => ({ employee: e, items: appointments.filter((a) => a.employeeId === e.id) })),
    [employees, appointments],
  );

  return (
    <Card className="hidden overflow-hidden p-0 md:block">
      <div className="overflow-x-auto">
        <div className="min-w-fit">
          <div className="border-border bg-card sticky top-0 z-10 flex border-b">
            <div className="w-16 shrink-0" />
            {columns.map(({ employee: e, items }) => (
              <div key={e.id} className="border-border flex min-w-[180px] flex-1 items-center gap-2 border-l px-3 py-3">
                <span className="size-3 rounded-full" style={{ backgroundColor: e.color }} />
                <span className="font-bold">{e.firstName}</span>
                <span className="text-muted-foreground text-xs">
                  {items.filter((a) => !isInactive(a.status)).length}
                </span>
              </div>
            ))}
          </div>
          <div className="relative flex" style={{ height }}>
            <div className="w-16 shrink-0">
              {slots.map((h) => (
                <div key={h} className="border-border/60 relative border-b text-right" style={{ height: HOUR_PX }}>
                  <span className="text-muted-foreground absolute top-1 right-2 px-1 text-xs font-semibold">
                    {String(h).padStart(2, "0")}:00
                  </span>
                </div>
              ))}
            </div>
            {columns.map(({ employee: e, items }) => (
              <div
                key={e.id}
                className={cn("border-border relative min-w-[180px] flex-1 border-l", onCreate && "cursor-copy")}
                onClick={(ev) => {
                  if (!onCreate || ev.target !== ev.currentTarget) return;
                  const y = ev.nativeEvent.offsetY;
                  const minutes = hours.start * 60 + Math.floor((y / HOUR_PX) * 4) * 15;
                  const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
                  onCreate({ employeeId: e.id, time });
                }}
              >
                {slots.map((h) => (
                  <div key={h} className="border-border/60 pointer-events-none border-b" style={{ height: HOUR_PX }} />
                ))}
                {items.map((a) => {
                  const top = ((minutesInTz(a.startsAt, tz) - hours.start * 60) / 60) * HOUR_PX;
                  const h = Math.max((a.durationMinutes / 60) * HOUR_PX - 3, 26);
                  return (
                    <button
                      key={a.id}
                      onClick={() => onSelect(a.id)}
                      className={cn(
                        "bg-card ring-border absolute inset-x-1.5 flex flex-col justify-start overflow-hidden rounded-[10px_3px_3px_3px] border-l-4 px-2.5 py-1.5 text-left shadow-sm ring-1 transition hover:shadow-md",
                        isInactive(a.status) && "line-through opacity-45",
                        a.status === "COMPLETED" && "bg-success-soft",
                      )}
                      style={{ top, height: h, borderLeftColor: a.employeeColor ?? e.color }}
                      data-testid="appointment"
                    >
                      <div className="truncate text-[13px] font-bold">{customerLabel(a)}</div>
                      <div className="text-muted-foreground truncate text-xs">
                        {formatDate(a.startsAt, "HH:mm", tz)} · {a.serviceName}
                        {a.atHome && " · à domicile"}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
            {now !== null && now >= hours.start * 60 && now <= hours.end * 60 && (
              <div
                className="pointer-events-none absolute inset-x-0 z-[5] flex items-center"
                style={{ top: ((now - hours.start * 60) / 60) * HOUR_PX }}
              >
                <span className="bg-brand ml-14 size-2.5 rounded-full" />
                <span className="bg-brand h-0.5 flex-1" />
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ───────────── Vue liste (mobile) ───────────── */

function AgendaList({
  appointments,
  tz,
  onSelect,
  empty,
  className,
}: {
  appointments: BoardAppointment[];
  tz: string;
  onSelect: (id: string) => void;
  empty: string;
  className?: string;
}) {
  if (appointments.length === 0) {
    return (
      <p
        className={cn(
          "rounded-asym border-border text-muted-foreground border border-dashed p-8 text-center text-sm",
          className,
        )}
      >
        {empty}
      </p>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {appointments.map((a) => (
        <AppointmentChip key={a.id} a={a} tz={tz} onSelect={onSelect} />
      ))}
    </div>
  );
}

function AppointmentChip({
  a,
  tz,
  onSelect,
  compact = false,
}: {
  a: BoardAppointment;
  tz: string;
  onSelect: (id: string) => void;
  compact?: boolean;
}) {
  return (
    <button
      onClick={() => onSelect(a.id)}
      className={cn(
        "rounded-asym-sm border-border bg-card flex w-full items-center gap-3 border border-l-4 text-left transition hover:shadow-sm",
        compact ? "p-2" : "p-3",
        isInactive(a.status) && "opacity-50",
      )}
      style={{ borderLeftColor: a.employeeColor ?? undefined }}
      data-testid="appointment"
    >
      <div className={cn("tabular shrink-0 font-extrabold", compact ? "text-xs" : "text-[15px]")}>
        {formatDate(a.startsAt, "HH:mm", tz)}
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn("truncate font-bold", compact ? "text-xs" : "text-[15px]")}>{customerLabel(a)}</div>
        <div className={cn("text-muted-foreground truncate", compact ? "text-[11px]" : "text-sm")}>
          {a.serviceName}
          {!compact && a.employeeName && ` · ${a.employeeName}`}
          {a.atHome && " · à domicile"}
        </div>
      </div>
      {!compact && <Badge variant={STATUS_BADGE[a.status]}>{APPOINTMENT_STATUS_LABELS[a.status]}</Badge>}
    </button>
  );
}

/* ───────────── Vue semaine ───────────── */

function WeekGrid({
  days,
  today,
  appointments,
  tz,
  onSelect,
  onDay,
}: {
  days: string[];
  today: string;
  appointments: BoardAppointment[];
  tz: string;
  onSelect: (id: string) => void;
  onDay: (d: string) => void;
}) {
  const byDay = new Map<string, BoardAppointment[]>(days.map((d) => [d, []]));
  for (const a of appointments) byDay.get(formatDate(a.startsAt, "yyyy-MM-dd", tz))?.push(a);
  return (
    <div className="grid gap-3 md:grid-cols-7">
      {days.map((d) => {
        const items = byDay.get(d) ?? [];
        return (
          <div
            key={d}
            className={cn(
              "rounded-asym-sm border-border bg-card flex min-h-24 flex-col gap-2 border p-2.5",
              d === today && "border-brand",
            )}
          >
            <button
              onClick={() => onDay(d)}
              className="hover:text-brand flex items-baseline justify-between gap-2 px-1 text-left"
            >
              <span className="text-sm font-extrabold capitalize">{formatDate(`${d}T12:00:00`, "EEE d")}</span>
              <span className="text-muted-foreground text-xs">
                {items.filter((a) => !isInactive(a.status)).length} RDV
              </span>
            </button>
            {items.length === 0 ? (
              <span className="text-faint px-1 text-xs">Libre</span>
            ) : (
              items.map((a) => <AppointmentChip key={a.id} a={a} tz={tz} onSelect={onSelect} compact />)
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ───────────── Détail et changement de statut ───────────── */

function AppointmentDetail({
  appointment: a,
  onClose,
  onEdit,
  tz,
  currency,
  salonName,
  canManage,
  canPos,
  canUpdateOwn,
}: Props & { appointment: BoardAppointment | null; onClose: () => void; onEdit: (a: BoardAppointment) => void }) {
  const { pending, run } = useServerAction();
  if (!a) return null;
  const allowed = NEXT_STATUSES[a.status].filter((s) => canManage || (canUpdateOwn && OWN_STATUSES.includes(s)));
  const statuses = a.saleId ? [] : allowed;
  const when = formatDate(a.startsAt, "EEEE d MMMM 'à' HH:mm", tz);
  const phone = a.customerPhone?.replace(/\D/g, "");
  const reminder = `Bonjour ${a.customerFirstName ?? ""}, nous vous rappelons votre rendez-vous chez ${salonName} le ${when} (${a.serviceName}). À bientôt !`;

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Badge variant={STATUS_BADGE[a.status]}>{APPOINTMENT_STATUS_LABELS[a.status]}</Badge>
            {a.saleId && <Badge variant="success">Encaissé</Badge>}
          </div>
          <DialogTitle className="mt-2">{customerLabel(a)}</DialogTitle>
          <DialogDescription className="capitalize">{when}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <dl className="rounded-asym-sm bg-muted grid grid-cols-2 gap-3 p-4 text-sm">
            <div>
              <dt className="text-muted-foreground text-xs">Prestation</dt>
              <dd className="font-bold">{a.serviceName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">Prix</dt>
              <dd className="font-bold">{a.servicePrice !== null ? formatMoney(a.servicePrice, currency) : "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">Coiffeur</dt>
              <dd className="flex items-center gap-1.5 font-bold">
                <span className="size-2.5 rounded-full" style={{ backgroundColor: a.employeeColor ?? undefined }} />
                {a.employeeName ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">Durée</dt>
              <dd className="flex items-center gap-1 font-bold">
                <Clock className="size-3.5" /> {formatDuration(a.durationMinutes)}
              </dd>
            </div>
          </dl>
          {a.atHome && (
            <p className="bg-muted/60 flex items-start gap-2 rounded-[10px] p-3 text-sm font-semibold">
              <House className="mt-0.5 size-4 shrink-0" />À domicile{a.address ? ` : ${a.address}` : ""}
            </p>
          )}
          {a.notes && <p className="border-border rounded-[10px] border p-3 text-sm italic">{a.notes}</p>}
          {phone && (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <a href={`tel:${a.customerPhone}`}>
                  <Phone /> {formatPhone(a.customerPhone)}
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a
                  href={`https://wa.me/${phone.length === 9 ? `221${phone}` : phone}?text=${encodeURIComponent(reminder)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle /> Rappel WhatsApp
                </a>
              </Button>
            </div>
          )}
          {a.customerId && canManage && (
            <Link
              href={`/clients/${a.customerId}`}
              className="text-brand text-sm font-semibold underline-offset-4 hover:underline"
            >
              Voir la fiche client
            </Link>
          )}
          {statuses.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="kicker-muted">Changer le statut</div>
              <div className="flex flex-wrap gap-2">
                {statuses.map((s) => (
                  <Button
                    key={s}
                    variant={s === "CANCELLED" || s === "NO_SHOW" ? "outline" : "secondary"}
                    className={cn((s === "CANCELLED" || s === "NO_SHOW") && "text-destructive")}
                    disabled={pending}
                    onClick={() =>
                      run(() => setAppointmentStatusAction(a.id, s), {
                        success: `Statut : ${APPOINTMENT_STATUS_LABELS[s]}`,
                        onSuccess: onClose,
                      })
                    }
                  >
                    {STATUS_ACTION_LABELS[s]}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          {canManage && !a.saleId && !isInactive(a.status) && (
            <Button variant="outline" onClick={() => onEdit(a)}>
              Modifier
            </Button>
          )}
          {a.saleId ? (
            <Button asChild variant="outline">
              <Link href={`/ventes/${a.saleId}`}>
                Voir la vente {a.saleNumber ? formatSaleNumber(a.saleNumber) : ""}
              </Link>
            </Button>
          ) : (
            canPos &&
            !isInactive(a.status) && (
              <Button asChild variant="brand">
                <Link href={`/caisse?rdv=${a.id}`}>
                  <ShoppingBag /> Encaisser
                </Link>
              </Button>
            )
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
