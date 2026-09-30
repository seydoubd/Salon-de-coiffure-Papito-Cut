"use client";
import { Check, Megaphone, MonitorPlay, Plus, Printer, ShoppingBag, Undo2, UserX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/field";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerAction } from "@/hooks/use-server-action";
import { QUEUE_STATUS_LABELS } from "@/lib/domain/constants";
import { formatWait } from "@/lib/domain/queue";
import { cn } from "@/lib/utils";
import { callNextAction, createTicketAction, setTicketStatusAction, startTicketAction } from "@/server/actions/queue";

export type QueueTicket = {
  id: string;
  number: number;
  status: "WAITING" | "IN_PROGRESS" | "DONE" | "LEFT";
  customerName: string | null;
  serviceName: string | null;
  preferredEmployeeId: string | null;
  preferredName: string | null;
  employeeId: string | null;
  employeeName: string | null;
  calledAt: string | null;
  saleId: string | null;
  waitMinutes: number | null;
};
export type QueueBarber = { id: string; firstName: string; color: string };

const NONE = "none";

/** Accueil des jours d'affluence : tickets numérotés, appel par coiffeur, encaissement. */
export function QueueBoard({
  tickets,
  barbers,
  services,
  canCheckout,
}: {
  tickets: QueueTicket[];
  barbers: QueueBarber[];
  services: { id: string; name: string }[];
  canCheckout: boolean;
}) {
  const router = useRouter();
  const { pending, run } = useServerAction();
  const [newOpen, setNewOpen] = useState(false);

  // La file évolue depuis plusieurs postes : rafraîchissement régulier.
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [router]);

  const waiting = tickets.filter((t) => t.status === "WAITING");
  const inProgress = tickets.filter((t) => t.status === "IN_PROGRESS");
  const finished = tickets.filter((t) => t.status === "DONE" || t.status === "LEFT").reverse();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Jours d'affluence"
        title="File d'attente"
        description="Donnez un numéro à chaque client, puis appelez-le quand un coiffeur se libère."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/affichage-file" target="_blank">
                <MonitorPlay /> Écran d&apos;affichage
              </Link>
            </Button>
            <Button variant="brand" size="lg" onClick={() => setNewOpen(true)} data-testid="new-ticket">
              <Plus /> Nouveau ticket
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        <Stat label="En attente" value={waiting.length} testId="waiting-count" />
        <Stat label="En cours" value={inProgress.length} />
        <Stat label="Servis" value={tickets.filter((t) => t.status === "DONE").length} />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="kicker">Coiffeurs</h2>
        {barbers.length === 0 ? (
          <p className="text-muted-foreground text-sm">Ajoutez vos coiffeurs pour appeler les clients.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {barbers.map((b) => {
              const current = inProgress.filter((t) => t.employeeId === b.id);
              const forHim = waiting.filter((t) => !t.preferredEmployeeId || t.preferredEmployeeId === b.id).length;
              return (
                <Card key={b.id} className="flex flex-col gap-3 p-4" data-testid={`barber-${b.firstName}`}>
                  <div className="flex items-center gap-2">
                    <span className="size-3 rounded-full" style={{ background: b.color }} aria-hidden />
                    <span className="font-extrabold">{b.firstName}</span>
                    <span className="text-muted-foreground ml-auto text-xs">{forHim} en attente pour lui</span>
                  </div>
                  {current.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Libre</p>
                  ) : (
                    current.map((t) => (
                      <div
                        key={t.id}
                        className="bg-muted/60 flex flex-col gap-2 rounded-[10px] p-3"
                        data-testid="current-ticket"
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="tabular text-2xl font-black">{t.number}</span>
                          <span className="min-w-0 truncate text-sm font-semibold">
                            {t.customerName ?? "Client"}
                            {t.serviceName && <span className="text-muted-foreground"> · {t.serviceName}</span>}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {canCheckout && (
                            <Button asChild size="sm" variant="brand">
                              <Link href={`/caisse?ticket=${t.id}`}>
                                <ShoppingBag /> Encaisser
                              </Link>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => run(() => setTicketStatusAction(t.id, "DONE"), { success: "Terminé" })}
                          >
                            <Check /> Terminé
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                  <Button
                    variant={current.length === 0 ? "default" : "outline"}
                    disabled={pending || forHim === 0}
                    onClick={() => run(() => callNextAction(b.id))}
                    data-testid={`call-next-${b.firstName}`}
                  >
                    <Megaphone /> Appeler le suivant
                  </Button>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">En attente</CardTitle>
        </CardHeader>
        <CardContent>
          {waiting.length === 0 ? (
            <EmptyState
              icon={Plus}
              title="Personne n'attend"
              description="Touchez « Nouveau ticket » à l'arrivée d'un client."
            />
          ) : (
            <ul className="divide-border divide-y" data-testid="waiting-list">
              {waiting.map((t, i) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="tabular w-12 text-3xl font-black">{t.number}</span>
                  <div className="min-w-[12rem] flex-1">
                    <div className="truncate font-semibold">
                      {t.customerName ?? "Client"}
                      {t.serviceName && <span className="text-muted-foreground font-normal"> · {t.serviceName}</span>}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {t.preferredName ? `Veut ${t.preferredName}` : "Premier disponible"} ·{" "}
                      {i === 0 ? "prochain" : `${i} avant lui`}
                      {t.waitMinutes !== null && <> · attente {formatWait(t.waitMinutes)}</>}
                    </div>
                  </div>
                  <div className="ml-auto flex gap-1">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline" disabled={pending || barbers.length === 0}>
                          <Megaphone /> Prendre
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {barbers.map((b) => (
                          <DropdownMenuItem key={b.id} onSelect={() => run(() => startTicketAction(t.id, b.id))}>
                            {b.firstName}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button asChild size="icon-sm" variant="ghost" aria-label={`Imprimer le ticket ${t.number}`}>
                      <Link href={`/ticket-file/${t.id}`} target="_blank">
                        <Printer />
                      </Link>
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="text-muted-foreground"
                      disabled={pending}
                      aria-label={`Le client ${t.number} est parti`}
                      onClick={() => run(() => setTicketStatusAction(t.id, "LEFT"))}
                    >
                      <UserX />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {finished.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Terminés et partis</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-border divide-y">
              {finished.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="tabular w-10 font-black">{t.number}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {t.customerName ?? "Client"}
                    {t.employeeName && <span className="text-muted-foreground"> · {t.employeeName}</span>}
                  </span>
                  <Badge variant={t.status === "DONE" ? (t.saleId ? "success" : "outline") : "warning"}>
                    {t.status === "DONE" && t.saleId ? "Encaissé" : QUEUE_STATUS_LABELS[t.status]}
                  </Badge>
                  {!t.saleId && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={pending}
                      aria-label={`Remettre le ${t.number} en attente`}
                      onClick={() => run(() => setTicketStatusAction(t.id, "WAITING"))}
                    >
                      <Undo2 />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <NewTicketDialog open={newOpen} onOpenChange={setNewOpen} services={services} barbers={barbers} />
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: number; testId?: string }) {
  return (
    <div className="rounded-asym-sm border-border bg-card border p-3 sm:p-4">
      <div className="kicker-muted">{label}</div>
      <div className="tabular mt-1 text-3xl font-extrabold" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

function NewTicketDialog({
  open,
  onOpenChange,
  services,
  barbers,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  services: { id: string; name: string }[];
  barbers: QueueBarber[];
}) {
  const { pending, run } = useServerAction();
  const [name, setName] = useState("");
  const [serviceId, setServiceId] = useState(NONE);
  const [barberId, setBarberId] = useState(NONE);
  const [created, setCreated] = useState<{ id: string; number: number } | null>(null);

  function reset() {
    setName("");
    setServiceId(NONE);
    setBarberId(NONE);
    setCreated(null);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
    >
      <DialogContent>
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Ticket créé</DialogTitle>
              <DialogDescription>Donnez ce numéro au client.</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <div
                className="tabular py-4 text-center text-[96px] leading-none font-black"
                data-testid="created-number"
              >
                {created.number}
              </div>
            </DialogBody>
            <DialogFooter className="flex-col gap-2 sm:flex-row">
              <Button variant="outline" onClick={reset}>
                <Plus /> Nouveau ticket
              </Button>
              <Button asChild variant="brand">
                <Link href={`/ticket-file/${created.id}?print=1`} target="_blank">
                  <Printer /> Imprimer le ticket
                </Link>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  createTicketAction({
                    customerName: name.trim() || null,
                    serviceId: serviceId === NONE ? null : serviceId,
                    preferredEmployeeId: barberId === NONE ? null : barberId,
                  }),
                { onSuccess: (r) => setCreated(r) },
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Nouveau ticket</DialogTitle>
              <DialogDescription>Tout est facultatif : un numéro suffit.</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <Field label="Nom du client" htmlFor="q-name">
                <Input id="q-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
              </Field>
              <Field label="Prestation">
                <Select value={serviceId} onValueChange={setServiceId}>
                  <SelectTrigger aria-label="Prestation">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Pas encore choisie</SelectItem>
                    {services.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Coiffeur">
                <Select value={barberId} onValueChange={setBarberId}>
                  <SelectTrigger aria-label="Coiffeur">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Premier disponible</SelectItem>
                    {barbers.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.firstName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="submit" size="lg" className={cn("w-full")} disabled={pending} data-testid="create-ticket">
                {pending ? "Création…" : "Donner un numéro"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
