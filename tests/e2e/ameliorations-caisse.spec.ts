import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("dépense « Produits » depuis la caisse : le bouton d'enregistrement reste accessible", async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 640 });
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.getByTestId("cash-out").click();
  await page.getByTestId("out-expense").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Produits" }).click();
  await dialog.getByLabel("Ajouter au stock").click();
  await page.screenshot({ path: `test-results/depense-produits-${isMobile(page) ? "mobile" : "pc"}.png` });
  const save = dialog.getByRole("button", { name: "Enregistrer la dépense" });
  await expect(save).toBeInViewport();
});

test("la caisse s'ouvre sur les prestations récentes et une vente oubliée peut être datée", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await expect(page.getByRole("tab", { name: "Récentes" })).toHaveAttribute("aria-selected", "true");

  await page.getByTestId("service-tile").first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
  await page.locator("[data-testid=sale-date]:visible").fill(yesterday);
  await expect(page.locator("text=/Vente du /").locator("visible=true").first()).toBeVisible();
  await page.screenshot({ path: `test-results/vente-datee-${isMobile(page) ? "mobile" : "pc"}.png` });
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();
});
