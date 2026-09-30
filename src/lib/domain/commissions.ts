import type { CompensationType } from "./constants";
import { applyRate } from "./money";

export type CommissionEmployee = {
  compensationType: CompensationType;
  /** Taux par défaut de l'employé (points de base). */
  commissionRate: number;
};

/**
 * Taux de commission applicable à une prestation réalisée par un employé.
 * - Salaire fixe : aucune commission.
 * - Commission / mixte : le taux propre à la prestation prime, sinon le taux de l'employé.
 */
export function resolveCommissionRate(employee: CommissionEmployee | null, serviceRate: number | null): number {
  if (!employee || employee.compensationType === "FIXED") return 0;
  return serviceRate ?? employee.commissionRate;
}

/** Produit vendu : seul le taux propre au produit compte (aucun par défaut), quel que soit le contrat. */
export function resolveProductCommissionRate(employee: CommissionEmployee | null, productRate: number | null): number {
  return employee ? (productRate ?? 0) : 0;
}

export function computeCommission(lineTotal: number, rate: number): number {
  return applyRate(lineTotal, rate);
}

/** Rémunération estimée d'une période : fixe + commissions nettes. */
export function computeEstimatedPay(
  employee: CommissionEmployee & { fixedSalary: number },
  commissionsTotal: number,
): number {
  const fixed = employee.compensationType === "COMMISSION" ? 0 : employee.fixedSalary;
  const variable = employee.compensationType === "FIXED" ? 0 : commissionsTotal;
  return fixed + variable;
}
