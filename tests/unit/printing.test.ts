import { describe, expect, it } from "vitest";
import { encodeReceipt, encodeText, formatRow, wrap } from "@/lib/printing/escpos";
import { formatNumber } from "@/lib/format";
import { buildReceipt, normalizeReceiptWidth, type ReceiptInput } from "@/lib/printing/receipt";

const input: ReceiptInput = {
  width: 58,
  salon: {
    name: "Salon Élégance",
    address: "Dakar",
    phone: "77 000 00 00",
    currency: "FCFA",
    timezone: "Africa/Dakar",
    footer: "Merci !",
    logoFileId: null,
  },
  sale: {
    number: 12,
    createdAt: new Date("2026-09-29T10:30:00Z"),
    status: "COMPLETED",
    cashierName: "Awa",
    customerName: "Fatou Diop",
    subtotal: 20000,
    discountAmount: 2000,
    total: 18000,
    items: [
      { name: "Knotless Braids très longues avec extensions", quantity: 1, lineSubtotal: 15000, employeeName: "Awa" },
      { name: "Brushing", quantity: 2, lineSubtotal: 5000, employeeName: null },
    ],
    payments: [
      { kind: "PAYMENT", method: "CASH", amount: 18000, amountReceived: 20000, changeGiven: 2000, reference: null },
    ],
  },
};

describe("modèle de ticket", () => {
  it("n'accepte que 58 ou 80 mm (80 par défaut)", () => {
    expect(normalizeReceiptWidth(58)).toBe(58);
    expect(normalizeReceiptWidth(undefined)).toBe(80);
    expect(normalizeReceiptWidth(72)).toBe(80);
  });

  it("contient le numéro, le total et le rendu monnaie", () => {
    const r = buildReceipt(input);
    const flat = r.lines.map((l) => (l.kind === "row" ? `${l.left}|${l.right}` : l.kind === "text" ? l.text : "---"));
    expect(flat).toContain("Reçu|V-00012");
    expect(flat).toContain("Date|29/09/2026 10:30");
    expect(flat.some((l) => l.startsWith("TOTAL|18"))).toBe(true);
    expect(flat.some((l) => l.startsWith("  Rendu|2"))).toBe(true);
    expect(flat).toContain("2 x Brushing|5 000");
  });
});

describe("encodage ESC/POS", () => {
  it("encode les accents français en PC850", () => {
    expect(encodeText("é")).toEqual([0x82]);
    expect(encodeText("à ç É")).toEqual([0x85, 0x20, 0x87, 0x20, 0x90]);
    expect(encodeText("œ")).toEqual([0x6f, 0x65]);
    expect(encodeText(" ")).toEqual([0x20]);
  });

  it("aligne libellé et montant sur la largeur du rouleau", () => {
    const [line] = formatRow("Total", "18 000", 32);
    expect(line).toHaveLength(32);
    expect(line.startsWith("Total")).toBe(true);
    expect(line.endsWith("18 000")).toBe(true);
  });

  it("renvoie à la ligne les libellés trop longs", () => {
    const lines = formatRow("Knotless Braids très longues avec extensions", "15 000", 32);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(32);
    expect(lines.at(-1)!.endsWith("15 000")).toBe(true);
    expect(wrap("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });

  it("produit un flux initialisé, en PC850, terminé par une coupe", () => {
    const bytes = [...encodeReceipt(buildReceipt(input))];
    expect(bytes.slice(0, 5)).toEqual([0x1b, 0x40, 0x1b, 0x74, 2]);
    expect(bytes.slice(-4)).toEqual([0x1d, 0x56, 66, 0]);
    expect(String.fromCharCode(...bytes)).toContain("Merci !");
    expect(String.fromCharCode(...bytes)).toContain("-".repeat(32) + "\n");
  });

  it("affiche la carte de fidélité et la remise de la coupe offerte", () => {
    const r = buildReceipt({
      ...input,
      sale: {
        ...input.sale,
        items: [{ name: "Dégradé", quantity: 1, lineSubtotal: 2000, employeeName: null, loyaltyDiscount: 3000 }],
        loyalty: { stamps: 8, target: 10, rewards: 0, url: "https://x/fidelite/abc" },
      },
    });
    const texts = r.lines.filter((l) => l.kind === "text").map((l) => (l as { text: string }).text);
    expect(texts).toContain(`  Coupe offerte fidélité (-${formatNumber(3000)})`);
    expect(texts).toContain("CARTE FIDÉLITÉ");
    expect(texts).toContain("8/10 tampons - plus que 2");
    expect(r.lines).toContainEqual({ kind: "qr", data: "https://x/fidelite/abc" });
  });
});
