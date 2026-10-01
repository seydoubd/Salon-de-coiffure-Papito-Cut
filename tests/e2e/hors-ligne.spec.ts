import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("sans internet, la vente est gardée sur l'appareil puis envoyée au retour de la connexion", async ({
  page,
  context,
}) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=method-WAVE]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();

  await context.setOffline(true);
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("sale-offline")).toBeVisible();
  await expect(page.getByTestId("offline-banner")).toContainText("Hors ligne · 1 en attente");
  await page.getByTestId("new-sale").click();

  await context.setOffline(false);
  await expect(page.getByTestId("offline-banner")).toBeHidden({ timeout: 15_000 });
  const queue = await page.evaluate(() => localStorage.getItem("papito-offline-queue-v1"));
  expect(JSON.parse(queue ?? "[]")).toHaveLength(0);
});
