import { expect, test } from "@playwright/test";
import { isMobile, login } from "./helpers";

test("plusieurs produits du même vendeur passent en dépôt-vente d'un coup", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/stock");
  await page.getByTestId("bulk-consignment").click();
  const dialog = page.getByRole("dialog");
  const items = dialog.getByTestId("bulk-consignment-item");
  await expect(items.first()).toBeVisible();
  // Le premier produit appartient au salon : on le décoche.
  if ((await items.count()) > 1) await items.first().getByRole("checkbox").uncheck();
  await dialog.getByLabel("Nom du vendeur").fill(`Vendeur e2e ${isMobile(page) ? "mobile" : "pc"}`);
  await page.screenshot({ path: `test-results/depot-lot-${isMobile(page) ? "mobile" : "pc"}.png` });
  await dialog.getByTestId("bulk-consignment-save").click();
  await expect(page.getByText(/passé\(s\) en dépôt-vente/)).toBeVisible();
});
