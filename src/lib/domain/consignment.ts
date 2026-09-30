/**
 * Dépôt-vente : la marchandise appartient au fournisseur. Rien n'est payé à la réception ;
 * à chaque vente, une part revient au fournisseur (montant fixe par unité ou pourcentage
 * du prix de vente affiché). Le salon garde la différence et verse le solde quand il veut.
 */

export const SUPPLIER_SHARE_TYPES = ["AMOUNT", "PERCENT"] as const;
export type SupplierShareType = (typeof SUPPLIER_SHARE_TYPES)[number];

export type ConsignmentTerms = {
  consignment: boolean;
  supplierShareAmount: number | null;
  /** Points de base (10 000 = 100 %). */
  supplierShareRate: number | null;
};

/** Part du fournisseur pour une unité vendue au prix affiché ; 0 hors dépôt-vente. */
export function supplierSharePer(terms: ConsignmentTerms, unitPrice: number): number {
  if (!terms.consignment) return 0;
  if (terms.supplierShareAmount !== null) return Math.min(terms.supplierShareAmount, unitPrice);
  if (terms.supplierShareRate !== null) return Math.round((unitPrice * terms.supplierShareRate) / 10_000);
  return 0;
}
