import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("le caissier fait valider une réduction par le code PIN du propriétaire, notée au journal", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();

  await page.getByRole("button", { name: "Ajouter une réduction" }).locator("visible=true").click();
  await page.getByRole("button", { name: "10 %" }).click();
  await page.getByTestId("approval-pin").fill("9999");
  await page.getByTestId("approval-submit").click();
  await expect(page.getByText("Code PIN incorrect.")).toBeVisible();
  await page.getByTestId("approval-pin").fill("1234");
  await page.getByTestId("approval-submit").click();
  await expect(page.locator("button:visible", { hasText: "Réduction 10 %" })).toBeVisible();

  await page.locator("[data-testid=method-WAVE]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  await page.context().clearCookies();
  await login(page, "proprietaire@salon.demo");
  await page.goto("/parametres?onglet=journal&filtre=controles");
  await expect(page.getByText("Réduction accordée").first()).toBeVisible();
  await expect(page.getByText("Code PIN faux").first()).toBeVisible();
});
