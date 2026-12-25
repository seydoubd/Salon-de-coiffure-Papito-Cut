import "server-only";
import { TZDate } from "@date-fns/tz";
import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { buildIncomeStatement } from "@/lib/domain/accounting";
import {
  COMPENSATION_LABELS,
  EXPENSE_PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  type ExpensePaymentMethod,
  type PaymentMethod,
} from "@/lib/domain/constants";
import type { DateRange } from "@/lib/domain/dates";
import { REPORT_LABELS, sumColumns, type ReportKind, type ReportTable } from "@/lib/reports/table";
import { db } from "@/server/db";
import { customers, expenseCategories, expenses, sales, users } from "@/server/db/schema";
import { getUnpaidSummary } from "@/server/queries/records";
import {
  getCustomerStats,
  getEmployeePerformance,
  getExpensesByCategory,
  getIncomeBreakdown,
  getPaymentsByMethod,
  getRevenueByService,
  getSummary,
  getTipsAndGifts,
  type Scope,
} from "./analytics";
import { getCardsReport } from "./cards";
import { getProductSales, getStockSummary } from "./stock";

/** Nombre maximum de lignes détaillées exportées (transactions, dépenses). */
export const MAX_EXPORT_ROWS = 20_000;

/** Heure murale du salon, portée par les champs UTC (pour l'affichage et les exports). */
function wallClock(date: Date, tz: string): Date {
  const z = new TZDate(date.getTime(), tz);
  return new Date(Date.UTC(z.getFullYear(), z.getMonth(), z.getDate(), z.getHours(), z.getMinutes()));
}

type Ctx = Scope & { range: DateRange; fromYmd: string; toYmdExclusive: string };

async function synthese(c: Ctx): Promise<ReportTable> {
  const [summary, income, byCategory, cards, productSales, extras, unpaid] = await Promise.all([
    getSummary(c, c.range),
    getIncomeBreakdown(c, c.range),
    getExpensesByCategory(c, c.range),
    getCardsReport(c.salonId, c.range),
    getProductSales(c, c.range),
    getTipsAndGifts(c, { range: c.range }),
    getUnpaidSummary(c.salonId),
  ]);
  const st = buildIncomeStatement({ ...income, expenses: summary.expenses });
  const rows = [
    ["Chiffre d'affaires brut", st.gross],
    ["Remises", -st.discounts],
    ["Remboursements", -st.refunds],
    ["Chiffre d'affaires net", st.netRevenue],
    ["dont pas encore payé par les clients", -st.unpaid],
    ["Chiffre d'affaires réellement encaissé", st.collectedRevenue],
    ...byCategory.map((x) => [`Dépenses · ${x.category}`, -x.amount] as const),
    ["Total des dépenses", -st.expenses],
    ["Résultat après dépenses", st.operatingResult],
    ["Commissions dues non payées", -st.pendingCommissions],
    ["Résultat estimé", st.estimatedResult],
    ["Reste à encaisser des clients (ventes à payer plus tard, toutes dates)", unpaid.due],
    ["Nombre de ventes", summary.salesCount],
    ["Prestations réalisées", summary.services],
    ["Panier moyen", summary.averageBasket],
    ["Forfaits vendus (montant)", cards.sold.revenue],
    ["Séances de forfait utilisées", cards.used.sessions],
    ["Séances de forfait encore dues", cards.outstanding.sessions],
    ["Ventes de produits", productSales.totals.revenue],
    ["Marge sur produits", productSales.totals.margin],
    ["Bonus des clients pour les coiffeurs (hors CA)", extras.tips],
    ["Prestations et produits offerts (nombre)", extras.giftsCount],
    ["Prestations et produits offerts (valeur)", extras.giftsValue],
    ["Coût de la fidélité (remises + commissions)", extras.loyaltyValue + extras.loyaltyCommissions],
  ] as const;
  return {
    key: "synthese",
    title: REPORT_LABELS.synthese,
    columns: [
      { key: "label", label: "Indicateur", type: "text", width: 38 },
      { key: "value", label: "Valeur", type: "number", width: 16 },
    ],
    rows: rows.map(([label, value]) => ({ label, value })),
  };
}

async function ventes(c: Ctx): Promise<ReportTable> {
  const rows = await db
    .select({
      number: sales.number,
      createdAt: sales.createdAt,
      customer:
        sql`coalesce(nullif(trim(${customers.firstName} || ' ' || ${customers.lastName}), ''), ${sales.customerName}, 'Client de passage')`.mapWith(
          String,
        ),
      phone: customers.phone,
      items:
        sql`(select string_agg(si.name || case when si.quantity > 1 then ' ×' || si.quantity else '' end || case when si.offered_value > 0 then ' (offert)' else '' end, ', ' order by si.created_at) from sale_items si where si.sale_id = "sales"."id")`.mapWith(
          String,
        ),
      stylists:
        sql`(select string_agg(distinct si.employee_name, ', ') from sale_items si where si.sale_id = "sales"."id")`.mapWith(
          String,
        ),
      methods:
        sql`(select string_agg(distinct p.method::text, ',') from payments p where p.sale_id = "sales"."id" and p.kind = 'PAYMENT')`.mapWith(
          String,
        ),
      subtotal: sales.subtotal,
      discount: sales.discountAmount,
      refunded: sales.refundedAmount,
      total: sales.total,
      tip: sales.tipAmount,
      status: sales.status,
      cashier: users.fullName,
    })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .leftJoin(users, eq(users.id, sales.cashierId))
    .where(and(eq(sales.salonId, c.salonId), gte(sales.createdAt, c.range.start), lt(sales.createdAt, c.range.end)))
    .orderBy(asc(sales.createdAt))
    .limit(MAX_EXPORT_ROWS);
  const table = rows.map((r) => ({
    number: r.number,
    date: wallClock(r.createdAt, c.tz),
    customer: r.customer,
    phone: r.phone,
    items: r.items === "null" ? "" : r.items,
    stylists: r.stylists === "null" ? "" : r.stylists,
    methods:
      r.methods && r.methods !== "null"
        ? r.methods
            .split(",")
            .map((m) => PAYMENT_METHOD_LABELS[m as PaymentMethod] ?? m)
            .join(", ")
        : "",
    subtotal: r.subtotal,
    discount: r.discount,
    refunded: r.refunded,
    net: r.status === "CANCELLED" ? 0 : r.total - r.refunded,
    tip: r.status === "CANCELLED" ? 0 : r.tip,
    status: SALE_STATUS_LABELS[r.status],
    cashier: r.cashier,
  }));
  return {
    key: "ventes",
    title: REPORT_LABELS.ventes,
    columns: [
      { key: "number", label: "N°", type: "number", width: 6 },
      { key: "date", label: "Date", type: "datetime", width: 21 },
      { key: "customer", label: "Client", type: "text", width: 20 },
      { key: "phone", label: "Téléphone", type: "text", width: 15 },
      { key: "items", label: "Prestations", type: "text", width: 30 },
      { key: "stylists", label: "Coiffeur(s)", type: "text", width: 18 },
      { key: "methods", label: "Paiement", type: "text", width: 16 },
      { key: "subtotal", label: "Sous-total", type: "money", width: 13 },
      { key: "discount", label: "Remise", type: "money", width: 10 },
      { key: "refunded", label: "Remboursé", type: "money", width: 13 },
      { key: "net", label: "CA net", type: "money", width: 12 },
      { key: "tip", label: "Bonus coiffeur", type: "money", width: 13 },
      { key: "status", label: "Statut", type: "text", width: 12 },
      { key: "cashier", label: "Caisse", type: "text", width: 14 },
    ],
    rows: table,
    totals: sumColumns(table, ["subtotal", "discount", "refunded", "net", "tip"], "customer"),
  };
}

async function prestations(c: Ctx): Promise<ReportTable> {
  const rows = (await getRevenueByService(c, c.range, 500)).map((r) => ({ ...r }));
  return {
    key: "prestations",
    title: REPORT_LABELS.prestations,
    columns: [
      { key: "name", label: "Prestation", type: "text", width: 30 },
      { key: "category", label: "Catégorie", type: "text", width: 20 },
      { key: "quantity", label: "Quantité", type: "number", width: 10 },
      { key: "revenue", label: "CA net", type: "money", width: 14 },
    ],
    rows,
    totals: sumColumns(rows, ["quantity", "revenue"], "name"),
  };
}

async function coiffeurs(c: Ctx): Promise<ReportTable> {
  const perf = await getEmployeePerformance(c, c.range);
  const rows = perf.rows.map((r) => ({
    name: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
    compensation: COMPENSATION_LABELS[r.employee.compensationType],
    services: r.services,
    customers: r.customers,
    revenue: r.revenue,
    commissions: r.commissions,
    pending: r.pendingCommissions,
  }));
  return {
    key: "coiffeurs",
    title: REPORT_LABELS.coiffeurs,
    columns: [
      { key: "name", label: "Coiffeur", type: "text", width: 24 },
      { key: "compensation", label: "Rémunération", type: "text", width: 16 },
      { key: "services", label: "Prestations", type: "number", width: 12 },
      { key: "customers", label: "Clients", type: "number", width: 10 },
      { key: "revenue", label: "CA généré", type: "money", width: 14 },
      { key: "commissions", label: "Commissions", type: "money", width: 14 },
      { key: "pending", label: "Dont à payer", type: "money", width: 14 },
    ],
    rows,
    totals: sumColumns(rows, ["services", "revenue", "commissions", "pending"], "name"),
  };
}

async function paiements(c: Ctx): Promise<ReportTable> {
  const rows = (await getPaymentsByMethod(c, c.range)).map((r) => ({
    method: PAYMENT_METHOD_LABELS[r.method],
    count: r.count,
    amount: r.amount,
  }));
  return {
    key: "paiements",
    title: REPORT_LABELS.paiements,
    columns: [
      { key: "method", label: "Moyen de paiement", type: "text", width: 22 },
      { key: "count", label: "Paiements", type: "number", width: 12 },
      { key: "amount", label: "Montant net", type: "money", width: 16 },
    ],
    rows,
    totals: sumColumns(rows, ["count", "amount"], "method"),
  };
}

async function clients(c: Ctx): Promise<ReportTable> {
  const stats = await getCustomerStats(c, c.range);
  const rows = stats.top.map((r) => ({
    name: `${r.firstName} ${r.lastName}`.trim(),
    phone: r.phone,
    visits: r.visits,
    spent: r.spent,
  }));
  const summary = [
    { name: "Clients identifiés", visits: stats.identified },
    { name: "Nouveaux clients", visits: stats.newCount },
    { name: "Clients fidèles (déjà venus)", visits: stats.returning },
    { name: "Ventes sans fiche client", visits: stats.anonymousSales },
    { name: "Panier moyen", spent: stats.averageBasket },
  ].map((r) => ({ phone: null, visits: null, spent: null, ...r }));
  return {
    key: "clients",
    title: REPORT_LABELS.clients,
    columns: [
      { key: "name", label: "Client", type: "text", width: 30 },
      { key: "phone", label: "Téléphone", type: "text", width: 16 },
      { key: "visits", label: "Visites", type: "number", width: 10 },
      { key: "spent", label: "Dépensé", type: "money", width: 14 },
    ],
    rows: [...summary, { name: "Meilleurs clients de la période", phone: null, visits: null, spent: null }, ...rows],
  };
}

async function depenses(c: Ctx): Promise<ReportTable> {
  const rows = await db
    .select({
      date: expenses.date,
      category: expenseCategories.name,
      description: expenses.description,
      method: expenses.paymentMethod,
      fromRegister: expenses.paidFromRegister,
      amount: expenses.amount,
      user: users.fullName,
    })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .leftJoin(users, eq(users.id, expenses.createdById))
    .where(
      and(
        eq(expenses.salonId, c.salonId),
        isNull(expenses.deletedAt),
        gte(expenses.date, c.fromYmd),
        lt(expenses.date, c.toYmdExclusive),
      ),
    )
    .orderBy(asc(expenses.date), asc(expenses.createdAt))
    .limit(MAX_EXPORT_ROWS);
  const table = rows.map((r) => ({
    date: new Date(`${r.date}T00:00:00Z`),
    category: r.category,
    description: r.description,
    method: EXPENSE_PAYMENT_METHOD_LABELS[r.method as ExpensePaymentMethod],
    fromRegister: r.fromRegister ? "Tiroir" : r.method === "CASH" ? "Réserve" : "—",
    amount: r.amount,
    user: r.user,
  }));
  return {
    key: "depenses",
    title: REPORT_LABELS.depenses,
    columns: [
      { key: "date", label: "Date", type: "date", width: 12 },
      { key: "category", label: "Catégorie", type: "text", width: 16 },
      { key: "description", label: "Description", type: "text", width: 34 },
      { key: "method", label: "Paiement", type: "text", width: 14 },
      { key: "fromRegister", label: "Espèces de", type: "text", width: 12 },
      { key: "amount", label: "Montant", type: "money", width: 12 },
      { key: "user", label: "Saisie par", type: "text", width: 18 },
    ],
    rows: table,
    totals: sumColumns(table, ["amount"], "category"),
  };
}

async function forfaits(c: Ctx): Promise<ReportTable> {
  const r = await getCardsReport(c.salonId, c.range);
  const rows = [
    ...r.byPlan.map((p) => ({ label: `Vendu · ${p.name}`, count: p.count, amount: p.revenue })),
    { label: "Total des forfaits vendus", count: r.sold.count, amount: r.sold.revenue },
    { label: "Séances utilisées (valeur)", count: r.used.sessions, amount: r.used.value },
    {
      label: "Séances encore dues, toutes périodes (valeur)",
      count: r.outstanding.sessions,
      amount: r.outstanding.value,
    },
  ];
  return {
    key: "forfaits",
    title: REPORT_LABELS.forfaits,
    columns: [
      { key: "label", label: "Ligne", type: "text", width: 40 },
      { key: "count", label: "Nombre", type: "number", width: 10 },
      { key: "amount", label: "Montant", type: "money", width: 14 },
    ],
    rows,
  };
}

async function produits(c: Ctx): Promise<ReportTable> {
  const [{ lines, totals }, stock] = await Promise.all([getProductSales(c, c.range), getStockSummary(c.salonId)]);
  const rows = lines.map((r) => ({
    name: r.name,
    category: r.category,
    quantity: r.quantity,
    revenue: r.revenue,
    cost: r.cost,
    margin: r.margin,
  }));
  return {
    key: "produits",
    title: REPORT_LABELS.produits,
    columns: [
      { key: "name", label: "Produit", type: "text", width: 28 },
      { key: "category", label: "Rayon", type: "text", width: 18 },
      { key: "quantity", label: "Vendus", type: "number", width: 10 },
      { key: "revenue", label: "CA net", type: "money", width: 14 },
      { key: "cost", label: "Coût d'achat", type: "money", width: 14 },
      { key: "margin", label: "Marge", type: "money", width: 14 },
    ],
    rows: [
      ...rows,
      {
        name: "Stock actuel (valeur d'achat)",
        category: `${stock.units} unités`,
        quantity: null,
        revenue: null,
        cost: stock.costValue,
        margin: null,
      },
    ],
    totals: { name: "Total des ventes", ...totals },
  };
}

const BUILDERS: Record<ReportKind, (c: Ctx) => Promise<ReportTable>> = {
  synthese,
  ventes,
  prestations,
  coiffeurs,
  paiements,
  clients,
  depenses,
  forfaits,
  produits,
};

export function buildReport(kind: ReportKind, ctx: Ctx): Promise<ReportTable> {
  return BUILDERS[kind](ctx);
}

export type ReportContext = Ctx;
