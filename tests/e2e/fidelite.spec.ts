import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("coupe offerte par la fidélité : remise plafonnée, reçu et carte publique", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  // Affiche du comptoir : page dédiée, sans la coque de l'application.
  await page.goto("/affiche-fidelite");
  await expect(page.getByTestId("loyalty-poster")).toContainText("Scanne et récupère ta carte fidélité");
  await expect(page.getByTestId("loyalty-poster")).toContainText("10 tampons = ta coupe offerte");

  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  // Rokhaya Mbaye n'a pas de forfait : on lui donne 10 tampons à la main.
  await page.goto("/clients?q=Rokhaya");
  await page
    .getByRole("link", { name: /Rokhaya Mbaye/ })
    .first()
    .click();
  await page.getByTestId("loyalty-adjust").click();
  await page.getByTestId("loyalty-delta").fill("10");
  await page.getByTestId("loyalty-note").fill("Test de bout en bout");
  await page.getByTestId("loyalty-adjust-save").click();
  await expect(page.getByTestId("loyalty-status")).toContainText("Coupe offerte disponible");

  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);
  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=pos-loyalty]:visible")).toContainText("Coupe offerte disponible");
  await page.locator("[data-testid=use-loyalty-reward]:visible").first().click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  // Coupe à 5 000, plafond 3 000 : reste 2 000.
  await expect(page.locator("[data-testid=cart-total]:visible")).toContainText(/2\s?000/);
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  // Fiche client : la coupe offerte est consommée.
  await page.goto("/clients?q=Rokhaya");
  await page
    .getByRole("link", { name: /Rokhaya Mbaye/ })
    .first()
    .click();
  await expect(page.getByTestId("loyalty-status")).toContainText("0/10");

  // Carte publique : accessible sans session via le lien WhatsApp.
  const href = await page.getByTestId("loyalty-whatsapp").getAttribute("href");
  const url = decodeURIComponent(href ?? "").match(/https?:\/\/\S+\/fidelite\/[0-9a-f]{32}/)?.[0];
  expect(url).toBeTruthy();
  await page.context().clearCookies();
  await page.goto(url!);
  await expect(page.getByTestId("public-loyalty")).toContainText("Rokhaya");
  await expect(page.getByTestId("stamp-grid")).toBeVisible();
});
