import { describe, expect, it } from "vitest";
import { CATEGORY_COLORS, nextCategoryColor } from "@/lib/domain/category-colors";

describe("couleurs des catégories", () => {
  it("propose la première couleur libre de la palette", () => {
    expect(nextCategoryColor([])).toBe(CATEGORY_COLORS[0].hex);
    expect(nextCategoryColor([CATEGORY_COLORS[0].hex.toLowerCase(), CATEGORY_COLORS[1].hex])).toBe(
      CATEGORY_COLORS[2].hex,
    );
  });

  it("reprend la palette dans l'ordre quand tout est pris", () => {
    const all = CATEGORY_COLORS.map((c) => c.hex);
    expect(nextCategoryColor(all)).toBe(CATEGORY_COLORS[0].hex);
  });

  it("n'a que des couleurs distinctes au format #RRGGBB", () => {
    const hexes = CATEGORY_COLORS.map((c) => c.hex);
    expect(new Set(hexes).size).toBe(hexes.length);
    for (const h of hexes) expect(h).toMatch(/^#[0-9A-F]{6}$/);
  });
});
