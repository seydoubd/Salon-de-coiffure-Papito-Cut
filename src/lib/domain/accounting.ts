/** Comptabilité de gestion : compte de résultat simplifié et trésorerie par moyen de paiement. */
import { EXPENSE_PAYMENT_METHODS, type ExpensePaymentMethod } from "./constants";

export type IncomeInput = {
  /** Total des prestations et forfaits avant remise. */
  gross: number;
  discounts: number;
  refunds: number;
  /** Charges saisies (les commissions payées y figurent, catégorie Salaires). */
  expenses: number;
  /** Commissions dues mais pas encore payées. */
  pendingCommissions: number;
  /** Reste dû par les clients sur les ventes de la période (« payer plus tard ») : vendu, pas encore encaissé. */
  unpaid?: number;
};

export type IncomeStatement = Omit<IncomeInput, "unpaid"> & {
  netRevenue: number;
  unpaid: number;
  /** Chiffre d'affaires net réellement encaissé : le net moins ce que les clients doivent encore. */
  collectedRevenue: number;
  /** Résultat après charges payées, sur l'argent réellement encaissé (sans ce que les clients doivent encore). */
  operatingResult: number;
  /** Résultat après provision des commissions encore dues. */
  estimatedResult: number;
  /** Marge estimée en points de base (1 % = 100), null si pas de CA. */
  marginBps: number | null;
};

export function buildIncomeStatement(input: IncomeInput): IncomeStatement {
  const netRevenue = input.gross - input.discounts - input.refunds;
  const unpaid = input.unpaid ?? 0;
  const operatingResult = netRevenue - unpaid - input.expenses;
  const estimatedResult = operatingResult - input.pendingCommissions;
  return {
    ...input,
    unpaid,
    collectedRevenue: netRevenue - unpaid,
    netRevenue,
    operatingResult,
    estimatedResult,
    marginBps: netRevenue - unpaid > 0 ? Math.round((estimatedResult * 10_000) / (netRevenue - unpaid)) : null,
  };
}

export type TreasuryRow = { method: ExpensePaymentMethod; inflow: number; outflow: number; balance: number };

/** Entrées (encaissements nets des remboursements) et sorties (dépenses) par moyen de paiement. */
export function buildTreasury(
  inflows: { method: string; amount: number }[],
  outflows: { method: string; amount: number }[],
): { rows: TreasuryRow[]; inflow: number; outflow: number; balance: number } {
  const sum = (list: { method: string; amount: number }[], m: string) =>
    list.filter((r) => r.method === m).reduce((a, r) => a + r.amount, 0);
  const rows = EXPENSE_PAYMENT_METHODS.map((method) => {
    const inflow = sum(inflows, method);
    const outflow = sum(outflows, method);
    return { method, inflow, outflow, balance: inflow - outflow };
  }).filter((r) => r.inflow !== 0 || r.outflow !== 0);
  const inflow = rows.reduce((a, r) => a + r.inflow, 0);
  const outflow = rows.reduce((a, r) => a + r.outflow, 0);
  return { rows, inflow, outflow, balance: inflow - outflow };
}

/** Aligne CA et dépenses mois par mois (clé YYYY-MM), mois manquants à 0. */
export function mergeMonthly(
  months: string[],
  revenue: { bucket: string; revenue: number }[],
  expenses: { bucket: string; amount: number }[],
) {
  const r = new Map(revenue.map((x) => [x.bucket, x.revenue]));
  const e = new Map(expenses.map((x) => [x.bucket, x.amount]));
  return months.map((month) => {
    const rev = r.get(month) ?? 0;
    const exp = e.get(month) ?? 0;
    return { month, revenue: rev, expenses: exp, result: rev - exp };
  });
}
