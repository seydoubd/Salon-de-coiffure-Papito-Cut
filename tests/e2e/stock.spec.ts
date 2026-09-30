import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("stock : produit créé, réception, vente en caisse et mouvement tracé", async ({ page }) => {
  const name = `Pommade ${Date.now().toString(36)}`;
  const row = () => page.getByTestId("product-row").filter({ hasText: name });

  await login(page, "proprietaire@salon.demo");
  await page.goto("/stock");
  await page.getByTestId("new-product").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nom du produit").fill(name);
  await dialog.getByLabel("Prix de vente (FCFA)").fill("2000");
  await dialog.getByLabel("Prix d'achat (FCFA)").fill("1200");
  await dialog.getByLabel("Quantité en stock").fill("4");
  await dialog.getByLabel("Alerte à partir de").fill("2");
  await dialog.getByTestId("save-product").click();
  await expect(row().getByTestId("stock-qty")).toHaveText("4");

  // Réception de 6 unités : la dépense est créée d'office.
  await row()
    .getByRole("button", { name: `Réception de ${name}` })
    .click();
  const reception = page.getByRole("dialog");
  await reception.getByLabel("Quantité reçue").fill("6");
  await expect(reception.getByTestId("reception-expense-note")).toContainText("Dépenses (Produits)");
  await reception.getByTestId("save-reception").click();
  await expect(row().getByTestId("stock-qty")).toHaveText("10");
  await page.goto("/depenses");
  await expect(page.getByTestId("expense-stock").filter({ hasText: name })).toBeVisible();

  // Vente en caisse, onglet Produits.
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.getByRole("tab", { name: "Produits" }).click();
  await page.getByTestId("product-tile").filter({ hasText: name }).click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toContainText(name);
  await page.locator("[data-testid=method-CASH]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  await page.goto("/stock");
  await expect(row().getByTestId("stock-qty")).toHaveText("9");
  await expect(page.getByTestId("low-count")).toBeVisible();
  await page.getByRole("tab", { name: "Mouvements" }).click();
  await expect(page.getByTestId("movement-list").locator("li", { hasText: name }).first()).toContainText("Vente");
});

test("un caissier vend les produits mais n'accède pas au stock", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/stock");
  await expect(page).not.toHaveURL(/\/stock/);
});
