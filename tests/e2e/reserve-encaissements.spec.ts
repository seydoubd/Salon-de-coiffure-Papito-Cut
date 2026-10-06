import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login, readAmount } from "./helpers";

test("le patron paie une dépense avec la réserve quand le tiroir ne suffit pas", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  const before = await readAmount(page, "expected-cash");
  const label = `Réserve ${test.info().project.name}`;

  await page.getByTestId("cash-out").click();
  await page.getByTestId("out-expense").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Montant (FCFA)").fill(String(before + 50000));
  await dialog.getByLabel("Description").fill(label);
  await expect(page.getByTestId("source-drawer")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("drawer-short")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Enregistrer la dépense" })).toBeDisabled();

  await page.getByTestId("source-reserve").click();
  await expect(page.getByTestId("drawer-short")).toBeHidden();
  await dialog.getByRole("button", { name: "Enregistrer la dépense" }).click();
  await expect(page.getByText("Dépense enregistrée")).toBeVisible();
  expect(await readAmount(page, "expected-cash")).toBe(before);

  await page.goto("/depenses");
  const row = page.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible();
  if (!isMobile(page)) await expect(row.getByTestId("expense-reserve")).toBeVisible();
});

test("la caisse montre ce qui a été payé par Wave, avec la référence, jusqu'à la fermeture", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  const ref = `WV-${test.info().project.name}-${Date.now()}`;

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=method-WAVE]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByPlaceholder("Ex. TX123456").fill(ref);
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();
  await page.getByTestId("new-sale").click();

  await expect(page.getByTestId("payments-today")).toContainText("Wave");
  await page.getByTestId("payments-today").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("payment-total-WAVE")).not.toContainText(/^Wave\s*0 /);
  await expect(dialog.getByTestId("digital-payment").filter({ hasText: ref })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByTestId("close-register").click();
  await expect(page.getByTestId("close-other-methods")).toContainText("Wave");
});
