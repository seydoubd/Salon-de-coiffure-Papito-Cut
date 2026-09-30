import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

const cartTotal = async (page: import("@playwright/test").Page) =>
  Number(((await page.locator("[data-testid=cart-total]:visible").textContent()) ?? "").replace(/\D/g, ""));

test("prestation à domicile : frais de déplacement réglés en caisse et filtre des ventes", async ({ page }) => {
  // Le propriétaire fixe les frais de déplacement proposés.
  await login(page, "proprietaire@salon.demo");
  await page.goto("/parametres");
  const fee = page.getByLabel("Frais de déplacement (FCFA)");
  await fee.clear();
  await fee.fill("1500");
  await expect(fee).toHaveValue("1500");
  await page.getByRole("button", { name: "Enregistrer" }).last().click();
  await expect(page.getByText("Paramètres enregistrés")).toBeVisible();

  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await page.locator("[role=radio]:visible", { hasText: "Awa" }).first().click();
  const before = await cartTotal(page);

  await page.locator("[data-testid=home-toggle]:visible").click();
  await expect(page.locator("[data-testid=travel-fee]:visible")).toHaveValue("1500");
  await page.locator('[aria-label="Adresse du client"]:visible').fill("Mermoz, villa 12");
  await expect.poll(() => cartTotal(page)).toBe(before + 1500);

  await page.locator("[data-testid=method-WAVE]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();
  const saleRef = (await page.getByTestId("sale-number").textContent())?.trim();

  await page.goto("/ventes?lieu=domicile");
  await expect(page.locator(`text=${saleRef}`).locator("visible=true").first()).toBeVisible();
  await page.goto("/ventes?lieu=salon");
  await expect(page.locator(`text=${saleRef}`)).toHaveCount(0);
});
