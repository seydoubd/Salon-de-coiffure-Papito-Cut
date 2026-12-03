import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("le panier non validé est conservé quand on change de page", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toHaveCount(1);

  await page.goto("/ventes");
  await page.goto("/caisse");
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toHaveCount(1);
  await page.locator("button:visible", { hasText: "Vider" }).first().click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toHaveCount(0);
});

test("payer plus tard : la vente reste en attente puis est soldée", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/clients?q=Coumba");
  await page
    .getByRole("link", { name: /Coumba Diop/ })
    .first()
    .click();
  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  // Coumba a un forfait qui couvre la coupe : on le retire à la main, il ne doit pas revenir.
  const card = page.locator("[data-testid=use-card]:visible", { hasText: "Réglé par" });
  if (await card.count()) {
    await card.first().click();
    await expect(page.locator("[data-testid=use-card]:visible", { hasText: "Réglé par" })).toHaveCount(0);
  }
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("pay-LATER").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toContainText("En attente");
  await page.getByRole("link", { name: /Transaction/ }).click();

  await expect(page.getByText("En attente de paiement").first()).toBeVisible();
  await page.getByRole("button", { name: /Encaisser le reste/ }).click();
  await page.getByRole("button", { name: /^Encaisser \d/ }).click();
  await expect(page.getByText("Payée").first()).toBeVisible();
});
