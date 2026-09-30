/** Durée retenue pour un ticket sans prestation choisie. */
export const DEFAULT_QUEUE_MINUTES = 30;

export type WaitingTicket = { id: string; durationMinutes: number | null; preferredEmployeeId: string | null };
export type BusyBarber = { employeeId: string; remainingMinutes: number };

/**
 * Attente estimée (en minutes) de chaque ticket en attente, dans l'ordre de la file.
 * Chaque coiffeur est libre après sa prestation en cours ; un ticket va au coiffeur demandé,
 * sinon au premier coiffeur libre.
 */
export function estimateWaits(waiting: WaitingTicket[], busy: BusyBarber[], barberIds: string[]): Map<string, number> {
  const freeAt = new Map(barberIds.map((id) => [id, 0]));
  for (const b of busy) {
    if (freeAt.has(b.employeeId)) freeAt.set(b.employeeId, Math.max(0, b.remainingMinutes));
  }
  const result = new Map<string, number>();
  if (freeAt.size === 0) return result;
  for (const t of waiting) {
    const duration = t.durationMinutes ?? DEFAULT_QUEUE_MINUTES;
    let barber = t.preferredEmployeeId && freeAt.has(t.preferredEmployeeId) ? t.preferredEmployeeId : null;
    if (!barber) {
      for (const [id, at] of freeAt) if (barber === null || at < freeAt.get(barber)!) barber = id;
    }
    const start = freeAt.get(barber!)!;
    result.set(t.id, start);
    freeAt.set(barber!, start + duration);
  }
  return result;
}

/** Libellé court d'une attente : « maintenant », « ~15 min », « ~1 h 10 ». */
export function formatWait(minutes: number): string {
  if (minutes <= 0) return "maintenant";
  const rounded = Math.ceil(minutes / 5) * 5;
  if (rounded < 60) return `~${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `~${h} h ${String(m).padStart(2, "0")}` : `~${h} h`;
}
