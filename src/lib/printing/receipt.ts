import {
  EXPENSE_PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  type ExpensePaymentMethod,
  type PaymentMethod,
  type SaleStatus,
} from "@/lib/domain/constants";
import { formatDate, formatNumber, formatSaleNumber } from "@/lib/format";

/**
 * Modèle de ticket indépendant du support : le même contenu sert au rendu HTML
 * (impression navigateur, Wi-Fi / USB / AirPrint) et à l'encodage ESC/POS (Bluetooth).
 */
export const RECEIPT_WIDTHS = [58, 80] as const;
export type ReceiptWidth = (typeof RECEIPT_WIDTHS)[number];

/** Nombre de caractères par ligne en police standard (police A, 12×24). */
export const RECEIPT_COLUMNS: Record<ReceiptWidth, number> = { 58: 32, 80: 48 };

export type ReceiptLine =
  | {
      kind: "text";
      text: string;
      align?: "left" | "center";
      bold?: boolean;
      large?: boolean;
      small?: boolean;
      /** Très grand (numéro de ticket de file d'attente). */
      xl?: boolean;
    }
  | { kind: "row"; left: string; right: string; bold?: boolean; large?: boolean }
  | { kind: "rule" }
  /** QR code (lien de suivi d'un forfait). */
  | { kind: "qr"; data: string };

export type Receipt = { width: ReceiptWidth; logoUrl: string | null; lines: ReceiptLine[] };

export type ReceiptInput = {
  width: number | undefined;
  salon: {
    name: string;
    address: string | null;
    phone: string | null;
    currency: string;
    timezone: string;
    footer: string;
    logoFileId: string | null;
  };
  sale: {
    number: number;
    createdAt: Date;
    status: SaleStatus;
    cashierName: string;
    customerName: string | null;
    subtotal: number;
    discountAmount: number;
    /** Prestation à domicile. */
    atHome?: boolean;
    travelFee?: number;
    homeAddress?: string | null;
    total: number;
    /** Bonus du client pour un coiffeur, encaissé en plus du total. */
    tipAmount?: number;
    tipEmployeeName?: string | null;
    /** Reste à payer (vente « payer plus tard »). */
    amountDue?: number;
    items: Array<{
      name: string;
      quantity: number;
      lineSubtotal: number;
      employeeName: string | null;
      customerCardId?: string | null;
      offeredValue?: number;
      loyaltyDiscount?: number;
    }>;
    /** Carte de fidélité du client : solde actuel au moment de l'impression. */
    loyalty?: { stamps: number; target: number; rewards: number; url: string } | null;
    /** Forfaits vendus ou utilisés : solde et lien de suivi du client. */
    cards?: Array<{ name: string; remainingSessions: number; totalSessions: number; url: string }>;
    payments: Array<{
      kind: "PAYMENT" | "REFUND";
      method: PaymentMethod;
      amount: number;
      amountReceived: number | null;
      changeGiven: number;
      reference: string | null;
    }>;
  };
};

export function normalizeReceiptWidth(width: number | undefined): ReceiptWidth {
  return width === 58 ? 58 : 80;
}

export function buildReceipt({ width, salon, sale }: ReceiptInput): Receipt {
  const lines: ReceiptLine[] = [];
  const text = (t: string, o: Omit<Extract<ReceiptLine, { kind: "text" }>, "kind" | "text"> = {}) =>
    lines.push({ kind: "text", text: t, ...o });
  const row = (left: string, right: string, o: { bold?: boolean; large?: boolean } = {}) =>
    lines.push({ kind: "row", left, right, ...o });
  const rule = () => lines.push({ kind: "rule" });

  text(salon.name, { align: "center", bold: true, large: true });
  if (salon.address) text(salon.address, { align: "center" });
  if (salon.phone) text(`Tél. ${salon.phone}`, { align: "center" });
  rule();
  row("Reçu", formatSaleNumber(sale.number));
  row("Date", formatDate(sale.createdAt, "dd/MM/yyyy HH:mm", salon.timezone));
  row("Caisse", sale.cashierName);
  if (sale.customerName) row("Client", sale.customerName);
  if (sale.status !== "COMPLETED")
    text(`*** ${SALE_STATUS_LABELS[sale.status].toUpperCase()} ***`, { align: "center", bold: true });
  rule();
  for (const i of sale.items) {
    row(
      `${i.quantity > 1 ? `${i.quantity} x ` : ""}${i.name}`,
      i.customerCardId ? "Carte" : i.offeredValue ? "Offert" : formatNumber(i.lineSubtotal),
    );
    if (i.employeeName) text(`  par ${i.employeeName}`, { small: true });
    if (i.loyaltyDiscount) text(`  Coupe offerte fidélité (-${formatNumber(i.loyaltyDiscount)})`, { small: true });
  }
  rule();
  row("Sous-total", formatNumber(sale.subtotal));
  if (sale.discountAmount > 0) row("Réduction", `-${formatNumber(sale.discountAmount)}`);
  if (sale.atHome) {
    row("Déplacement à domicile", formatNumber(sale.travelFee ?? 0));
    if (sale.homeAddress) text(`  ${sale.homeAddress}`, { small: true });
  }
  row("TOTAL", `${formatNumber(sale.total)} ${salon.currency}`, { bold: true, large: true });
  if (sale.tipAmount) {
    row(`Bonus${sale.tipEmployeeName ? ` pour ${sale.tipEmployeeName}` : ""}`, formatNumber(sale.tipAmount));
    row("Payé", `${formatNumber(sale.total + sale.tipAmount)} ${salon.currency}`, { bold: true });
  }
  for (const p of sale.payments.filter((x) => x.kind === "PAYMENT")) {
    row(PAYMENT_METHOD_LABELS[p.method], formatNumber(p.amount));
    if (p.amountReceived !== null && p.changeGiven > 0) {
      row("  Reçu", formatNumber(p.amountReceived));
      row("  Rendu", formatNumber(p.changeGiven));
    }
    if (p.reference) text(`  Réf. ${p.reference}`, { small: true });
  }
  for (const p of sale.payments.filter((x) => x.kind === "REFUND")) {
    row(`Remboursé (${PAYMENT_METHOD_LABELS[p.method]})`, formatNumber(p.amount));
  }
  if (sale.status !== "CANCELLED" && (sale.amountDue ?? 0) > 0) {
    row("RESTE À PAYER", `${formatNumber(sale.amountDue!)} ${salon.currency}`, { bold: true });
  }
  for (const c of sale.status === "CANCELLED" ? [] : (sale.cards ?? [])) {
    rule();
    text(c.name, { align: "center", bold: true });
    text(`${c.remainingSessions} / ${c.totalSessions} séances restantes`, { align: "center" });
    lines.push({ kind: "qr", data: c.url });
    text("Scannez pour suivre votre forfait", { align: "center", small: true });
  }
  if (sale.loyalty && sale.status !== "CANCELLED") {
    const l = sale.loyalty;
    rule();
    text("CARTE FIDÉLITÉ", { align: "center", bold: true });
    text(
      l.rewards > 0
        ? `Coupe offerte disponible${l.rewards > 1 ? ` (${l.rewards})` : ""}`
        : `${l.stamps}/${l.target} tampons - plus que ${l.target - l.stamps}`,
      { align: "center" },
    );
    lines.push({ kind: "qr", data: l.url });
    text("Scannez pour voir votre carte", { align: "center", small: true });
  }
  if (salon.footer) {
    rule();
    text(salon.footer, { align: "center" });
  }
  return {
    width: normalizeReceiptWidth(width),
    logoUrl: salon.logoFileId ? `/api/files/${salon.logoFileId}` : null,
    lines,
  };
}

export type QueueTicketInput = {
  width: number | undefined;
  salon: { name: string; timezone: string; logoFileId: string | null };
  ticket: {
    number: number;
    createdAt: Date;
    customerName: string | null;
    serviceName: string | null;
    preferredName: string | null;
  };
  /** Personnes en attente avant ce ticket et attente estimée, au moment de l'impression. */
  ahead: number;
  waitLabel: string | null;
};

/** Ticket de file d'attente : grand numéro, prestation, attente estimée. */
export function buildQueueTicket({ width, salon, ticket, ahead, waitLabel }: QueueTicketInput): Receipt {
  const lines: ReceiptLine[] = [
    { kind: "text", text: salon.name, align: "center", bold: true, large: true },
    {
      kind: "text",
      text: formatDate(ticket.createdAt, "dd/MM/yyyy HH:mm", salon.timezone),
      align: "center",
      small: true,
    },
    { kind: "rule" },
    { kind: "text", text: "VOTRE NUMÉRO", align: "center", bold: true },
    { kind: "text", text: String(ticket.number), align: "center", bold: true, xl: true },
    { kind: "rule" },
  ];
  if (ticket.customerName) lines.push({ kind: "row", left: "Client", right: ticket.customerName });
  if (ticket.serviceName) lines.push({ kind: "row", left: "Prestation", right: ticket.serviceName });
  lines.push({ kind: "row", left: "Coiffeur", right: ticket.preferredName ?? "Sans préférence" });
  lines.push({ kind: "row", left: "Avant vous", right: ahead === 0 ? "personne" : `${ahead} pers.` });
  if (waitLabel) lines.push({ kind: "row", left: "Attente estimée", right: waitLabel });
  lines.push(
    { kind: "rule" },
    { kind: "text", text: "Merci de patienter, votre numéro sera appelé.", align: "center" },
  );
  return {
    width: normalizeReceiptWidth(width),
    logoUrl: salon.logoFileId ? `/api/files/${salon.logoFileId}` : null,
    lines,
  };
}

export type PayslipInput = {
  width: number | undefined;
  salon: { name: string; currency: string; timezone: string; logoFileId: string | null };
  employeeName: string;
  paidBy: string | null;
  payout: {
    periodFrom: string;
    periodTo: string;
    commissionsAmount: number;
    tipsAmount: number;
    fixedAmount: number;
    advancesAmount: number;
    netAmount: number;
    carriedOver: number;
    paymentMethod: ExpensePaymentMethod;
    createdAt: Date;
  };
  advances: Array<{ date: string; amount: number; note: string | null }>;
};

/** Reçu de paie d'un coiffeur (à imprimer et faire signer). */
export function buildPayslip({ width, salon, employeeName, paidBy, payout: p, advances }: PayslipInput): Receipt {
  const money = (v: number) => `${v < 0 ? "-" : ""}${formatNumber(Math.abs(v))} ${salon.currency}`;
  const day = (ymd: string, pattern = "dd/MM/yyyy") => formatDate(ymd, pattern, "UTC");
  const lines: ReceiptLine[] = [
    { kind: "text", text: salon.name, align: "center", bold: true, large: true },
    { kind: "text", text: "REÇU DE PAIE", align: "center", bold: true },
    { kind: "text", text: formatDate(p.createdAt, "dd/MM/yyyy HH:mm", salon.timezone), align: "center", small: true },
    { kind: "rule" },
    { kind: "row", left: "Coiffeur", right: employeeName, bold: true },
    { kind: "row", left: "Période", right: `${day(p.periodFrom, "dd/MM")} au ${day(p.periodTo)}` },
    { kind: "rule" },
    { kind: "row", left: "Commissions", right: money(p.commissionsAmount) },
  ];
  if (p.tipsAmount) lines.push({ kind: "row", left: "Bonus des clients", right: money(p.tipsAmount) });
  if (p.fixedAmount) lines.push({ kind: "row", left: "Fixe", right: money(p.fixedAmount) });
  for (const a of advances) {
    lines.push({
      kind: "row",
      left: `Avance ${day(a.date, "dd/MM")}${a.note ? ` ${a.note}` : ""}`,
      right: money(-a.amount),
    });
  }
  lines.push({ kind: "rule" }, { kind: "row", left: "NET VERSÉ", right: money(p.netAmount), bold: true, large: true });
  if (p.netAmount > 0)
    lines.push({ kind: "row", left: "Payé en", right: EXPENSE_PAYMENT_METHOD_LABELS[p.paymentMethod] });
  if (p.carriedOver > 0) lines.push({ kind: "row", left: "Reste d'avance reporté", right: money(p.carriedOver) });
  if (paidBy) lines.push({ kind: "row", left: "Payé par", right: paidBy });
  lines.push(
    { kind: "rule" },
    { kind: "text", text: "Signature du coiffeur", small: true },
    { kind: "text", text: " " },
    { kind: "text", text: " " },
    { kind: "text", text: "______________________", align: "center" },
  );
  return {
    width: normalizeReceiptWidth(width),
    logoUrl: salon.logoFileId ? `/api/files/${salon.logoFileId}` : null,
    lines,
  };
}
