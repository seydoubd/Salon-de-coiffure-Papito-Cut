/** Montants entiers (FCFA). Les taux sont en points de base : 10000 = 100 %. */
export const BPS = 10_000;

export function percentToBps(percent: number): number {
  return Math.round(percent * 100);
}

export function bpsToPercent(bps: number): number {
  return bps / 100;
}

/** Applique un taux en points de base à un montant, arrondi à l'unité. */
export function applyRate(amount: number, bps: number): number {
  return Math.round((amount * bps) / BPS);
}

/**
 * Répartit `total` proportionnellement aux `weights` en entiers.
 * La somme du résultat est exactement `total` (méthode du plus grand reste).
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sum === 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const raw = weights.map((w) => (total * w) / sum);
  const floored = raw.map((r) => Math.floor(r));
  let remainder = total - floored.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floored[i] += 1;
    remainder -= 1;
  }
  return floored;
}
