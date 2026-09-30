import { RECEIPT_COLUMNS, type Receipt } from "./receipt";

/**
 * Encodeur ESC/POS minimal pour imprimantes thermiques 58 / 80 mm.
 * Jeu de caractères : page de code PC850 (ESC t 2), la plus répandue sur les
 * imprimantes d'entrée de gamme, qui couvre les accents français.
 */
const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const CP850: Record<string, number> = {
  Ç: 0x80,
  ü: 0x81,
  é: 0x82,
  â: 0x83,
  ä: 0x84,
  à: 0x85,
  ç: 0x87,
  ê: 0x88,
  ë: 0x89,
  è: 0x8a,
  ï: 0x8b,
  î: 0x8c,
  Ä: 0x8e,
  É: 0x90,
  ô: 0x93,
  ö: 0x94,
  û: 0x96,
  ù: 0x97,
  Ö: 0x99,
  Ü: 0x9a,
  "×": 0x9e,
  á: 0xa0,
  í: 0xa1,
  ó: 0xa2,
  ú: 0xa3,
  ñ: 0xa4,
  Ñ: 0xa5,
  "«": 0xae,
  "»": 0xaf,
  Á: 0xb5,
  Â: 0xb6,
  À: 0xb7,
  Ê: 0xd2,
  Ë: 0xd3,
  È: 0xd4,
  Í: 0xd6,
  Î: 0xd7,
  Ï: 0xd8,
  Ó: 0xe0,
  Ô: 0xe2,
  Ú: 0xe9,
  Û: 0xea,
  Ù: 0xeb,
  "·": 0xfa,
};
const REPLACEMENTS: Record<string, string> = {
  œ: "oe",
  Œ: "OE",
  "’": "'",
  "‘": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  "€": "EUR",
};

/** Convertit une chaîne en octets PC850 ; les caractères inconnus deviennent leur lettre de base ou « ? ». */
export function encodeText(input: string): number[] {
  const out: number[] = [];
  for (const raw of input.replace(/[  ]/g, " ")) {
    const ch = REPLACEMENTS[raw] ?? raw;
    for (const c of ch) {
      const code = c.charCodeAt(0);
      if (code >= 0x20 && code < 0x7f) out.push(code);
      else if (CP850[c] !== undefined) out.push(CP850[c]);
      else {
        const base = c.normalize("NFD").replace(/[̀-ͯ]/g, "");
        out.push(base.length === 1 && base.charCodeAt(0) < 0x7f ? base.charCodeAt(0) : 0x3f);
      }
    }
  }
  return out;
}

function visibleLength(s: string) {
  return [...s.replace(/[  ]/g, " ")].reduce((n, c) => n + (REPLACEMENTS[c]?.length ?? 1), 0);
}

/** Découpe un texte en lignes de `width` caractères maximum, sans couper les mots si possible. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!current) current = word;
    else if (visibleLength(current) + 1 + visibleLength(word) <= width) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
    while (visibleLength(current) > width) {
      lines.push(current.slice(0, width));
      current = current.slice(width);
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

/** Ligne « libellé ……… montant » ; le libellé passe à la ligne s'il est trop long. */
export function formatRow(left: string, right: string, width: number): string[] {
  const rightLen = visibleLength(right);
  const maxLeft = Math.max(1, width - rightLen - 1);
  const parts = wrap(left, maxLeft);
  const last = parts.pop() ?? "";
  const pad = " ".repeat(Math.max(1, width - visibleLength(last) - rightLen));
  return [...parts, `${last}${pad}${right}`];
}

/** QR code natif de l'imprimante (GS ( k, modèle 2, correction M). */
export function encodeQr(data: string): number[] {
  const payload = Array.from(new TextEncoder().encode(data));
  const len = payload.length + 3;
  return [
    GS,
    0x28,
    0x6b,
    4,
    0,
    0x31,
    0x41,
    0x32,
    0x00, // modèle 2
    GS,
    0x28,
    0x6b,
    3,
    0,
    0x31,
    0x43,
    6, // taille du module
    GS,
    0x28,
    0x6b,
    3,
    0,
    0x31,
    0x45,
    0x31, // correction d'erreur M
    GS,
    0x28,
    0x6b,
    len & 0xff,
    len >> 8,
    0x31,
    0x50,
    0x30,
    ...payload, // données
    GS,
    0x28,
    0x6b,
    3,
    0,
    0x31,
    0x51,
    0x30, // impression
  ];
}

export function encodeReceipt(receipt: Receipt, opts: { cut?: boolean } = {}): Uint8Array<ArrayBuffer> {
  const cols = RECEIPT_COLUMNS[receipt.width];
  const bytes: number[] = [ESC, 0x40, ESC, 0x74, 2]; // initialisation + page de code PC850
  const line = (s: string) => bytes.push(...encodeText(s), LF);
  const setAlign = (a: "left" | "center") => bytes.push(ESC, 0x61, a === "center" ? 1 : 0);
  const setBold = (on: boolean) => bytes.push(ESC, 0x45, on ? 1 : 0);
  const setSize = (factor: 1 | 2 | 4) => bytes.push(GS, 0x21, factor === 4 ? 0x33 : factor === 2 ? 0x11 : 0x00);

  for (const l of receipt.lines) {
    if (l.kind === "rule") {
      setAlign("left");
      line("-".repeat(cols));
      continue;
    }
    if (l.kind === "qr") {
      setAlign("center");
      bytes.push(...encodeQr(l.data), LF);
      continue;
    }
    const factor = l.kind === "text" && l.xl ? 4 : l.large ? 2 : 1;
    const width = Math.floor(cols / factor);
    setBold(!!l.bold);
    setSize(factor);
    if (l.kind === "text") {
      setAlign(l.align ?? "left");
      for (const part of wrap(l.text, width)) line(part);
    } else {
      setAlign("left");
      for (const part of formatRow(l.left, l.right, width)) line(part);
    }
    setBold(false);
    setSize(1);
  }
  setAlign("left");
  bytes.push(LF, LF, LF);
  if (opts.cut !== false) bytes.push(GS, 0x56, 66, 0); // coupe partielle après avance
  return Uint8Array.from(bytes);
}
