import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("le caissier offre un shampoing (code du gérant) et le client laisse sa monnaie en bonus", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  await page.getByTestId("service-tile").filter({ hasText: "Shampoing" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  const lines = page.locator("[data-testid=cart-line]:visible");
  await expect(lines).toHaveCount(2);
  for (const i of [0, 1]) await lines.nth(i).locator("[role=radio]", { hasText: "Mariama" }).click();

  // Shampoing offert : le caissier fait valider par le patron.
  await lines.nth(1).getByTestId("edit-price").click();
  await page.getByTestId("offer-line").click();
  await page.getByTestId("approval-pin").fill("1234");
  await page.getByTestId("approval-submit").click();
  await expect(lines.nth(1).getByTestId("line-offered")).toBeVisible();
  await expect(page.locator("[data-testid=cart-total]:visible")).toContainText("5 000");

  // Le client donne 10 000 pour une coupe à 5 000 et laisse la monnaie au coiffeur.
  await page.locator("[data-testid=method-CASH]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByRole("button", { name: "10 000" }).click();
  await expect(page.getByTestId("change")).toContainText("5 000");
  await page.getByTestId("keep-change-tip").click();
  await expect(page.getByTestId("tip-employee").filter({ hasText: "Mariama" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("amount-due")).toContainText("10 000");
  await expect(page.getByTestId("change")).toContainText("0");
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();
  await expect(page.getByTestId("sale-tip")).toContainText("5 000");
  await expect(page.getByTestId("payment-success")).toContainText("Shampoing (offert)");

  // Le patron retrouve le bonus et l'offert dans le journal de caisse et le journal des contrôles.
  await page.context().clearCookies();
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse/journal");
  const extras = page.getByTestId("register-extras");
  await expect(extras).toContainText("Bonus des clients pour les coiffeurs");
  await expect(extras).toContainText("Offerts");
  await page.goto("/parametres?onglet=journal&filtre=controles");
  await expect(page.getByText("Offert au client").first()).toBeVisible();
});
