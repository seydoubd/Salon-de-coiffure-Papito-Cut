export type CashMovementLike = { amount: number };

/** Caisse théorique = fond initial + somme des mouvements signés. */
export function computeExpectedCash(openingFloat: number, movements: CashMovementLike[]): number {
  return openingFloat + movements.reduce((a, m) => a + m.amount, 0);
}

/** Écart = montant compté − montant théorique (négatif = manque). */
export function computeVariance(expected: number, counted: number): number {
  return counted - expected;
}

export function isVarianceNoteRequired(
  variance: number,
  role: string,
  requiredFor: readonly string[],
): boolean {
  return variance !== 0 && requiredFor.includes(role);
}
