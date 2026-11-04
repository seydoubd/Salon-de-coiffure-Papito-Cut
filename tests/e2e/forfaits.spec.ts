import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("une séance de forfait prépayé est validée sans paiement", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  // Coumba Diop a un « Forfait 6 coiffures » dans les données de démo.
  await page.goto("/clients?q=Coumba");
  await page
    .getByRole("link", { name: /Coumba Diop/ })
    .first()
    .click();
  await expect(page.getByText("Forfaits prépayés").first()).toBeVisible();
  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);

  await page.getByTestId("service-tile").filter({ hasText: "Brushing" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  // Le forfait en cours est appliqué d'office : la prestation compte une séance, rien à encaisser.
  await expect(page.locator("[data-testid=use-card]:visible").first()).toBeVisible();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await expect(page.locator("[data-testid=cart-total]:visible")).toContainText("0");
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-card").click();
  await expect(page.getByTestId("payment-success")).toContainText("Séance enregistrée");
});
