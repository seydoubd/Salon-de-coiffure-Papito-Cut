"use client";
import { CloudOff, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNumber } from "@/lib/format";
import {
  enqueue,
  isNetworkFailure,
  markError,
  newOpId,
  readQueue,
  removeOp,
  subscribeQueue,
  type OfflineKind,
  type PendingOp,
} from "@/lib/offline/queue";
import { cn } from "@/lib/utils";
import { syncOfflineOpAction } from "@/server/actions/offline";

type Ctx = {
  online: boolean;
  /** Opérations de ce compte encore sur l'appareil. */
  pending: PendingOp[];
  save: (op: { id?: string; kind: OfflineKind; payload: unknown; label: string; amount?: number | null }) => void;
};

const OfflineContext = createContext<Ctx>({ online: true, pending: [], save: () => {} });
export const useOffline = () => useContext(OfflineContext);

const KIND_LABELS: Record<OfflineKind, string> = { sale: "Vente", expense: "Dépense", ticket: "Ticket" };
const RETRY_MS = 30_000;

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/**
 * Mode hors ligne : garde les ventes, dépenses et tickets saisis pendant une coupure,
 * les envoie au retour d'internet (sans doublon) et affiche l'état en haut de l'écran.
 */
export function OfflineProvider({
  user,
  children,
}: {
  user: { id: string; fullName: string };
  children: React.ReactNode;
}) {
  const router = useRouter();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const queue = useSyncExternalStore(subscribeQueue, readQueue, readQueue);
  const mine = queue.filter((o) => o.userId === user.id);
  const others = queue.filter((o) => o.userId !== user.id);
  const [syncing, setSyncing] = useState(false);
  const busy = useRef(false);

  const flush = useCallback(async () => {
    if (busy.current || !navigator.onLine) return;
    const ops = readQueue().filter((o) => o.userId === user.id);
    if (!ops.length) return;
    busy.current = true;
    setSyncing(true);
    let sent = 0;
    try {
      for (const op of ops) {
        try {
          const res = await syncOfflineOpAction({
            id: op.id,
            kind: op.kind,
            createdAt: op.createdAt,
            payload: op.payload,
          });
          if (res.ok) {
            removeOp(op.id);
            sent++;
          } else markError(op.id, res.error);
        } catch (err) {
          if (isNetworkFailure(err)) break;
          markError(op.id, "Envoi impossible. Réessayez.");
        }
      }
    } finally {
      busy.current = false;
      setSyncing(false);
    }
    if (sent) {
      toast.success(sent === 1 ? "1 opération hors ligne envoyée" : `${sent} opérations hors ligne envoyées`);
      router.refresh();
    }
  }, [router, user.id]);

  // Envoi au retour d'internet, à l'ouverture, puis toutes les 30 s tant qu'il reste quelque chose.
  useEffect(() => {
    const first = window.setTimeout(() => void flush(), 0);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    const timer = window.setInterval(() => void flush(), RETRY_MS);
    return () => {
      window.removeEventListener("online", onOnline);
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [flush]);

  // Service worker : garde les écrans de travail pour pouvoir les rouvrir sans internet.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  const save = useCallback<Ctx["save"]>(
    ({ id, kind, payload, label, amount }) => {
      enqueue({
        id: id ?? newOpId(),
        kind,
        payload,
        label,
        amount: amount ?? null,
        userId: user.id,
        userName: user.fullName,
      });
    },
    [user.id, user.fullName],
  );

  return (
    <OfflineContext.Provider value={{ online, pending: mine, save }}>
      <OfflineBanner online={online} mine={mine} others={others} syncing={syncing} onSync={flush} />
      {children}
    </OfflineContext.Provider>
  );
}

function OfflineBanner({
  online,
  mine,
  others,
  syncing,
  onSync,
}: {
  online: boolean;
  mine: PendingOp[];
  others: PendingOp[];
  syncing: boolean;
  onSync: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (online && !mine.length && !others.length) return null;
  const errors = mine.filter((o) => o.error).length;
  const sales = mine.filter((o) => o.kind === "sale").length;
  const text = !online
    ? mine.length
      ? `Hors ligne · ${mine.length} en attente${sales ? ` (${sales} vente${sales > 1 ? "s" : ""})` : ""}`
      : "Hors ligne · les ventes sont gardées sur cet appareil"
    : errors
      ? `${errors} opération${errors > 1 ? "s" : ""} hors ligne à vérifier`
      : mine.length
        ? `${mine.length} opération${mine.length > 1 ? "s" : ""} en attente d'envoi`
        : `${others.length} opération${others.length > 1 ? "s" : ""} d'un autre compte en attente`;

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-4 lg:top-3">
        <button
          onClick={() => setOpen(true)}
          className={cn(
            "pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold shadow-lg",
            !online || errors ? "bg-warning text-white" : "bg-primary text-primary-foreground",
          )}
          data-testid="offline-banner"
        >
          {!online ? (
            <CloudOff className="size-4" />
          ) : errors ? (
            <TriangleAlert className="size-4" />
          ) : (
            <RefreshCw className={cn("size-4", syncing && "animate-spin")} />
          )}
          {text}
        </button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{online ? "Opérations à envoyer" : "Hors ligne"}</DialogTitle>
            <DialogDescription>
              {online
                ? "Elles ont été saisies pendant une coupure et partent automatiquement."
                : "Continuez à encaisser : tout est gardé sur cet appareil et sera envoyé au retour d'internet. Ne videz pas le navigateur."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-2">
            {mine.length === 0 && <p className="text-muted-foreground text-sm">Rien en attente.</p>}
            {mine.map((op) => (
              <div
                key={op.id}
                className={cn(
                  "rounded-asym-sm flex items-start justify-between gap-3 border p-3 text-sm",
                  op.error ? "border-warning/50 bg-warning-soft" : "border-border",
                )}
              >
                <div className="min-w-0">
                  <div className="font-bold">
                    {KIND_LABELS[op.kind]} · {op.label}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {new Date(op.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                    {op.amount != null && ` · ${formatNumber(op.amount)} FCFA`}
                  </div>
                  {op.error && <div className="text-warning mt-1 font-semibold">{op.error}</div>}
                </div>
                {op.error && <DiscardButton op={op} />}
              </div>
            ))}
            {others.length > 0 && (
              <p className="text-muted-foreground text-sm">
                {others.length} opération{others.length > 1 ? "s" : ""} saisie{others.length > 1 ? "s" : ""} par{" "}
                {[...new Set(others.map((o) => o.userName))].join(", ")} : elles partiront quand ce compte se
                reconnectera sur cet appareil.
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Fermer
            </Button>
            <Button variant="brand" disabled={!online || syncing || !mine.length} onClick={onSync}>
              <RefreshCw className={cn(syncing && "animate-spin")} /> {syncing ? "Envoi…" : "Envoyer maintenant"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DiscardButton({ op }: { op: PendingOp }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <Button size="sm" variant="destructive" onClick={() => removeOp(op.id)}>
      Confirmer
    </Button>
  ) : (
    <Button size="icon-sm" variant="ghost" aria-label="Abandonner cette opération" onClick={() => setConfirm(true)}>
      <Trash2 />
    </Button>
  );
}
