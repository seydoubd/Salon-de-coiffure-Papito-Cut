/**
 * Couleurs des catégories de prestations : tons doux et assez soutenus pour rester
 * visibles en bande ou en pastille sur fond blanc (le texte, lui, reste noir).
 */
export const CATEGORY_COLORS = [
  { hex: "#B4694A", name: "Terre cuite" },
  { hex: "#4F7196", name: "Bleu ardoise" },
  { hex: "#5E8C6A", name: "Sauge" },
  { hex: "#B08A3E", name: "Ocre" },
  { hex: "#7E5B8F", name: "Prune" },
  { hex: "#B0607A", name: "Vieux rose" },
  { hex: "#3F8A8C", name: "Canard" },
  { hex: "#8A7866", name: "Taupe" },
] as const;

export const DEFAULT_CATEGORY_COLOR = CATEGORY_COLORS[CATEGORY_COLORS.length - 1].hex;

/** Première couleur de la palette pas encore utilisée (sinon on reprend dans l'ordre). */
export function nextCategoryColor(used: readonly string[]): string {
  const taken = new Set(used.map((c) => c.toUpperCase()));
  const free = CATEGORY_COLORS.find((c) => !taken.has(c.hex.toUpperCase()));
  return (free ?? CATEGORY_COLORS[used.length % CATEGORY_COLORS.length]).hex;
}
