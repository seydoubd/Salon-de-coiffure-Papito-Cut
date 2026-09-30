import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("la propriétaire consulte la comptabilité et exporte les rapports", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");

  await page.goto("/comptabilite");
  await expect(page.getByText("Compte de résultat", { exact: true })).toBeVisible();
  await expect(page.getByText("Résultat estimé").first()).toBeVisible();

  await page.goto("/rapports?rapport=ventes");
  await expect(page.getByText("Toutes les transactions, y compris annulées et remboursées.")).toBeVisible();
  for (const format of ["csv", "xlsx", "pdf"] as const) {
    const res = await page.request.get(`/api/exports?rapport=ventes&format=${format}&period=month`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toContain(`.${format}`);
    expect((await res.body()).byteLength).toBeGreaterThan(200);
  }
});

test("les exports refusent un rôle sans accès aux rapports", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  const res = await page.request.get("/api/exports?rapport=ventes&format=csv");
  expect(res.status()).toBe(403);
});

test("la couleur d'une catégorie se change dans Prestations et apparaît en caisse", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/prestations");
  await page.getByRole("button", { name: "Catégories" }).click();
  await page.getByRole("button", { name: "Couleur de Tresses" }).click();
  await page.getByRole("button", { name: "Canard" }).click();
  await expect(page.getByText("Couleur mise à jour")).toBeVisible();

  await page.goto("/caisse");
  const chip = page.getByRole("tab", { name: "Tresses" });
  await expect(chip.locator("span[aria-hidden]")).toHaveCSS("background-color", "rgb(63, 138, 140)");
});
