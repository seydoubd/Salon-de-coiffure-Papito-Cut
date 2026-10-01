import type { OfflineKind, OfflineOp } from "@/lib/validators/offline";

/**
 * File d'attente locale (navigateur) des opérations faites pendant une coupure internet.
 * Chaque opération garde l'identifiant généré à la saisie : le serveur l'enregistre une seule fois.
 */
export type PendingOp = OfflineOp & {
  /** Compte qui a saisi l'opération : seul ce compte l'envoie, pour garder le bon auteur. */
  userId: string;
  userName: string;
  label: string;
  amount: number | null;
  error?: string;
};

const KEY = "papito-offline-queue-v1";
const EVENT = "papito-offline-queue";
let cache: { raw: string | null; ops: PendingOp[] } = { raw: null, ops: [] };

export function readQueue(): PendingOp[] {
  if (typeof window === "undefined") return EMPTY;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.ops;
  let ops: PendingOp[] = [];
  try {
    ops = raw ? (JSON.parse(raw) as PendingOp[]) : [];
  } catch {
    ops = [];
  }
  cache = { raw, ops };
  return ops;
}
const EMPTY: PendingOp[] = [];

function write(ops: PendingOp[]) {
  // Une erreur d'écriture ici signifierait perdre une vente : on la laisse remonter.
  window.localStorage.setItem(KEY, JSON.stringify(ops));
  window.dispatchEvent(new Event(EVENT));
}

export function enqueue(op: Omit<PendingOp, "createdAt"> & { createdAt?: string }) {
  const ops = readQueue().filter((o) => o.id !== op.id);
  write([...ops, { ...op, createdAt: op.createdAt ?? new Date().toISOString() }]);
}

export function removeOp(id: string) {
  write(readQueue().filter((o) => o.id !== id));
}

export function markError(id: string, error: string) {
  write(readQueue().map((o) => (o.id === id ? { ...o, error } : o)));
}

export function subscribeQueue(cb: () => void) {
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function newOpId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Vrai quand l'appel au serveur a échoué faute de réseau (et non à cause d'une règle métier). */
export function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /fetch|network|load failed|connexion/i.test(msg);
}

export type { OfflineKind };
