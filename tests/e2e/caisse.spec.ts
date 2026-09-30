import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("la caissière encaisse une prestation et la retrouve dans les transactions", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toHaveCount(1);

  // Coiffeur obligatoire avant l'encaissement.
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("pay-WAVE").click();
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
