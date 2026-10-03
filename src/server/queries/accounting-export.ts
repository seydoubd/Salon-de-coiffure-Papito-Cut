import "server-only";
import { TZDate } from "@date-fns/tz";
import { and, asc, eq, gte, isNull, lt } from "drizzle-orm";
import { EXPENSE_PAYMENT_METHOD_LABELS } from "@/lib/domain/constants";
import { fullName } from "@/lib/format";
import { sumColumns, type ReportTable } from "@/lib/reports/table";
import { db } from "@/server/db";
import {
  employeeAdvances,
  employeePayouts,
  employees,
  products,
  stockMovements,
  supplierPayouts,
  suppliers,
  users,
} from "@/server/db/schema";
import { getExpensesByCategory } from "./analytics";
import { buildReport, MAX_EXPORT_ROWS, type ReportContext } from "./reports";

const wallClock = (date: Date, tz: string) => {
  const z = new TZDate(date.getTime(), tz);
  return new Date(Date.UTC(z.getFullYear(), z.getMonth(), z.getDate(), z.getHours(), z.getMinutes()));
};
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

/**
 * Dossier mensuel pour le comptable : synthèse, ventes par moyen de paiement, dépenses par catégorie
 * et en détail, achats de stock, paie des coiffeurs, versements aux fournisseurs en dépôt-vente.
 */
export async function buildAccountingTables(c: ReportContext): Promise<ReportTable[]> {
  const [synthese, paiements, byCategory, depenses, purchases, payroll, advances, consignment] = await Promise.all([
    buildReport("synthese", c),
    buildReport("paiements", c),
    getExpensesByCategory(c, c.range),
    buildReport("depenses", c),
    db
      .select({
        at: stockMovements.createdAt,
        product: products.name,
        quantity: stockMovements.quantity,
        unitCost: stockMovements.unitCost,
        supplier: stockMovements.supplier,
        user: users.fullName,
      })
      .from(stockMovements)
      .innerJoin(products, eq(products.id, stockMovements.productId))
      .leftJoin(users, eq(users.id, stockMovements.createdById))
      .where(
        and(
          eq(stockMovements.salonId, c.salonId),
          eq(stockMovements.type, "PURCHASE"),
          gte(stockMovements.createdAt, c.range.start),
          lt(stockMovements.createdAt, c.range.end),
        ),
      )
      .orderBy(asc(stockMovements.createdAt))
      .limit(MAX_EXPORT_ROWS),
    db
      .select({ payout: employeePayouts, employee: { firstName: employees.firstName, lastName: employees.lastName } })
      .from(employeePayouts)
      .innerJoin(employees, eq(employees.id, employeePayouts.employeeId))
      .where(
        and(
          eq(employeePayouts.salonId, c.salonId),
          gte(employeePayouts.createdAt, c.range.start),
          lt(employeePayouts.createdAt, c.range.end),
        ),
      )
      .orderBy(asc(employeePayouts.createdAt)),
    db
      .select({ advance: employeeAdvances, employee: { firstName: employees.firstName, lastName: employees.lastName } })
      .from(employeeAdvances)
      .innerJoin(employees, eq(employees.id, employeeAdvances.employeeId))
      .where(
        and(
          eq(employeeAdvances.salonId, c.salonId),
          isNull(employeeAdvances.cancelledAt),
          gte(employeeAdvances.date, c.fromYmd),
          lt(employeeAdvances.date, c.toYmdExclusive),
        ),
      )
      .orderBy(asc(employeeAdvances.date)),
    db
      .select({ at: supplierPayouts.createdAt, supplier: suppliers.name, amount: supplierPayouts.amount })
      .from(supplierPayouts)
      .innerJoin(suppliers, eq(suppliers.id, supplierPayouts.supplierId))
      .where(
        and(
          eq(supplierPayouts.salonId, c.salonId),
          gte(supplierPayouts.createdAt, c.range.start),
          lt(supplierPayouts.createdAt, c.range.end),
        ),
      )
      .orderBy(asc(supplierPayouts.createdAt)),
  ]);

  const categoryRows = byCategory.map((r) => ({ category: r.category, count: r.count, amount: r.amount }));
  const purchaseRows = purchases.map((r) => ({
    date: wallClock(r.at, c.tz),
    product: r.product,
    quantity: r.quantity,
    unitCost: r.unitCost,
    amount: (r.unitCost ?? 0) * r.quantity,
    supplier: r.supplier,
    user: r.user,
  }));
  const payrollRows = [
    ...payroll.map(({ payout: p, employee }) => ({
      date: wallClock(p.createdAt, c.tz),
      employee: fullName(employee),
      kind: `Paie du ${p.periodFrom.slice(8)}/${p.periodFrom.slice(5, 7)} au ${p.periodTo.slice(8)}/${p.periodTo.slice(5, 7)}`,
      commissions: p.commissionsAmount,
      tips: p.tipsAmount,
      fixed: p.fixedAmount,
      advances: -p.advancesAmount,
      paid: p.netAmount,
      method: p.netAmount > 0 ? EXPENSE_PAYMENT_METHOD_LABELS[p.paymentMethod] : "",
    })),
    // Avances données dans le mois (déjà sorties de la trésorerie). Un reste reporté n'est pas un versement.
    ...advances
      .filter(({ advance: a }) => a.expenseId)
      .map(({ advance: a, employee }) => ({
        date: day(a.date),
        employee: fullName(employee),
        kind: a.note ? `Avance (${a.note})` : "Avance",
        commissions: null,
        tips: null,
        fixed: null,
        advances: null,
        paid: a.amount,
        method: EXPENSE_PAYMENT_METHOD_LABELS[a.paymentMethod],
      })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());
  const consignmentRows = consignment.map((r) => ({
    date: wallClock(r.at, c.tz),
    supplier: r.supplier,
    amount: r.amount,
  }));

  return [
    synthese,
    { ...paiements, title: "Ventes par moyen de paiement" },
    {
      key: "depenses-categories",
      title: "Dépenses par catégorie",
      columns: [
        { key: "category", label: "Catégorie", type: "text", width: 24 },
        { key: "count", label: "Nombre", type: "number", width: 10 },
        { key: "amount", label: "Montant", type: "money", width: 16 },
      ],
      rows: categoryRows,
      totals: sumColumns(categoryRows, ["count", "amount"], "category"),
    },
    { ...depenses, title: "Détail des dépenses" },
    {
      key: "achats-stock",
      title: "Achats de stock",
      columns: [
        { key: "date", label: "Date", type: "datetime", width: 16 },
        { key: "product", label: "Produit", type: "text", width: 26 },
        { key: "quantity", label: "Quantité", type: "number", width: 10 },
        { key: "unitCost", label: "Coût unitaire", type: "money", width: 13 },
        { key: "amount", label: "Montant", type: "money", width: 14 },
        { key: "supplier", label: "Fournisseur", type: "text", width: 18 },
        { key: "user", label: "Saisi par", type: "text", width: 16 },
      ],
      rows: purchaseRows,
      totals: sumColumns(purchaseRows, ["quantity", "amount"], "product"),
    },
    {
      key: "paie",
      title: "Paie des coiffeurs",
      columns: [
        { key: "date", label: "Date", type: "date", width: 12 },
        { key: "employee", label: "Coiffeur", type: "text", width: 20 },
        { key: "kind", label: "Opération", type: "text", width: 26 },
        { key: "commissions", label: "Commissions", type: "money", width: 13 },
        { key: "tips", label: "Bonus clients", type: "money", width: 13 },
        { key: "fixed", label: "Fixe", type: "money", width: 12 },
        { key: "advances", label: "Avances déduites", type: "money", width: 14 },
        { key: "paid", label: "Versé", type: "money", width: 13 },
        { key: "method", label: "Paiement", type: "text", width: 14 },
      ],
      rows: payrollRows,
      totals: sumColumns(payrollRows, ["paid"], "employee"),
    },
    {
      key: "depot-vente",
      title: "Versements dépôt-vente",
      columns: [
        { key: "date", label: "Date", type: "datetime", width: 16 },
        { key: "supplier", label: "Fournisseur", type: "text", width: 28 },
        { key: "amount", label: "Montant versé", type: "money", width: 16 },
      ],
      rows: consignmentRows,
      totals: sumColumns(consignmentRows, ["amount"], "supplier"),
    },
  ];
}
