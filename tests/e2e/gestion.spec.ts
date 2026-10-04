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

test("le dossier du comptable s'exporte en Excel et en PDF depuis la comptabilité", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/comptabilite");
  for (const format of ["xlsx", "pdf"] as const) {
    const href = await page.getByTestId(`accounting-${format}`).getAttribute("href");
    expect(href).toContain("rapport=comptable");
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toContain(`comptabilite-`);
    expect((await res.body()).byteLength).toBeGreaterThan(1000);
  }
  const caisse = await page.request.get("/api/exports?rapport=comptable&format=xlsx");
  expect(caisse.status()).toBe(200);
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

test("le propriétaire renomme une catégorie et change un prix depuis Prestations", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/prestations");

  // Renommer depuis l'en-tête du groupe, puis remettre le nom d'origine.
  await page.getByRole("button", { name: "Renommer Coloration" }).click();
  await page.getByLabel("Nouveau nom de Coloration").fill("Couleurs");
  await page.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(page.getByText("Catégorie renommée")).toBeVisible();
  await page.goto("/caisse");
  await expect(page.getByRole("tab", { name: "Couleurs" })).toBeVisible();
  await page.goto("/prestations");
  await page.getByRole("button", { name: "Renommer Couleurs" }).click();
  await page.getByLabel("Nouveau nom de Couleurs").fill("Coloration");
  await page.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(page.getByRole("button", { name: "Renommer Coloration" })).toBeVisible();

  // Toucher le prix pour le modifier, puis le remettre.
  for (const price of ["6000", "5000"]) {
    await page.getByRole("button", { name: "Modifier le prix de Masque" }).click();
    await page.getByLabel(/Prix de Masque/).fill(price);
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(page.getByRole("button", { name: "Modifier le prix de Masque" })).toContainText(
      price === "6000" ? "6 000" : "5 000",
    );
  }
});

test("le propriétaire supprime une prestation : elle disparaît de la caisse", async ({ page }, info) => {
  const name = info.project.name === "mobile" ? "Cornrows" : "Pose perruque";
  await login(page, "proprietaire@salon.demo");
  await page.goto("/prestations");
  await page.getByRole("button", { name: `Supprimer ${name}` }).click();
  await expect(page.getByRole("alertdialog")).toContainText("gardent son nom et son prix");
  await page.getByTestId("confirm-delete-service").click();
  await expect(page.getByText("Prestation supprimée")).toBeVisible();
  await expect(page.getByRole("button", { name: `Supprimer ${name}` })).toHaveCount(0);
  await page.goto("/caisse");
  await expect(page.getByTestId("service-tile").filter({ hasText: name })).toHaveCount(0);
});
