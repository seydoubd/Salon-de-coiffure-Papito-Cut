import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login, readAmount } from "./helpers";

test("la caissière encaisse une prestation et la retrouve dans les transactions", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toHaveCount(1);

  // Coiffeur obligatoire avant l'encaissement.
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  // Le moyen de paiement se choisit directement dans le panier.
  await page.locator("[data-testid=method-WAVE]:visible").click();
  await expect(page.locator("[data-testid=checkout]:visible")).toContainText("Wave");
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();
  const saleRef = (await page.getByTestId("sale-number").textContent())?.trim();
  expect(saleRef).toBeTruthy();

  await page.goto("/ventes");
  await expect(page.locator(`text=${saleRef}`).locator("visible=true").first()).toBeVisible();
});

test("une caissière n'a pas accès à la comptabilité", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/comptabilite");
  await expect(page).not.toHaveURL(/\/comptabilite/);
});

test("le tiroir se gère depuis l'écran de caisse : entrée d'argent, fermeture puis réouverture", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  const before = await readAmount(page, "expected-cash");
  await page.getByTestId("cash-in").click();
  const moveDialog = page.getByRole("dialog");
  await moveDialog.getByRole("button", { name: "5", exact: true }).click();
  await moveDialog.getByRole("button", { name: "000", exact: true }).click();
  await moveDialog.getByLabel("Motif").fill("Appoint de monnaie");
  await moveDialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(() => readAmount(page, "expected-cash")).toBe(before + 5000);
  const expected = before + 5000;

  await page.getByTestId("close-register").click();
  const closeDialog = page.getByRole("dialog");
  for (const digit of String(expected)) {
    await closeDialog.getByRole("button", { name: digit, exact: true }).click();
  }
  await expect(page.getByTestId("variance")).toContainText("0");
  await page.getByTestId("confirm-close").click();

  // Caisse fermée : le même écran propose d'ouvrir la journée.
  await expect(page.getByTestId("open-register")).toBeVisible();
  await page.getByTestId("open-register").click();
  await expect(page.getByTestId("expected-cash")).toBeVisible();
});
