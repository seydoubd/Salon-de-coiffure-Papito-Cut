import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login, readAmount } from "./helpers";

test("le caissier encaisse une prestation et la retrouve dans les transactions", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toHaveCount(1);

  // Coiffeur obligatoire avant l'encaissement.
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  // Le moyen de paiement se choisit directement dans le panier.
  await page.locator("[data-testid=method-WAVE]:visible").click();
  await expect(page.locator("[data-testid=checkout]:visible")).toContainText("Wave");
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();
  const saleRef = (await page.getByTestId("sale-number").textContent())?.trim();
  expect(saleRef).toBeTruthy();

  await page.goto("/ventes");
  await expect(page.locator(`text=${saleRef}`).locator("visible=true").first()).toBeVisible();
});

test("un caissier n'a pas accès à la comptabilité", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/comptabilite");
  await expect(page).not.toHaveURL(/\/comptabilite/);
});

test("le tiroir se gère depuis l'écran de caisse : entrée d'argent, fermeture puis réouverture", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  const before = await readAmount(page, "expected-cash");
  await page.getByTestId("cash-in").click();
  const moveDialog = page.getByRole("dialog");
  await moveDialog.getByRole("button", { name: "5", exact: true }).click();
  await moveDialog.getByRole("button", { name: "000", exact: true }).click();
  await moveDialog.getByLabel("Motif").fill("Appoint de monnaie");
  await moveDialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(() => readAmount(page, "expected-cash")).toBe(before + 5000);
  const expected = before + 5000;

  await page.getByTestId("close-register").click();
  const closeDialog = page.getByRole("dialog");
  for (const digit of String(expected)) {
    await closeDialog.getByRole("button", { name: digit, exact: true }).click();
  }
  await expect(page.getByTestId("variance")).toContainText("0");
  await page.getByTestId("confirm-close").click();

  // Caisse fermée : le même écran propose d'ouvrir la journée, avec le montant compté pré-rempli.
  await expect(page.getByTestId("open-register")).toBeVisible();
  const openingValue = async () => Number((await page.getByTestId("opening-float").inputValue()).replace(/\D/g, ""));
  await expect.poll(openingValue).toBe(expected);
  // La première touche remplace le montant proposé.
  for (const key of ["2", "0", "000"]) await page.getByRole("button", { name: key, exact: true }).click();
  await expect
    .poll(async () => Number((await page.getByTestId("opening-float").inputValue()).replace(/\D/g, "")))
    .toBe(20000);
  // Le champ se tape aussi au clavier.
  await page.getByTestId("opening-float").fill("30000");
  await page.getByTestId("open-register").click();
  await expect.poll(() => readAmount(page, "expected-cash")).toBe(30000);
});

test("le propriétaire corrige le fond de caisse après l'ouverture", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  const before = await readAmount(page, "expected-cash");
  const float = await readAmount(page, "correct-float");
  await page.getByTestId("correct-float").click();
  const dialog = page.getByRole("dialog");
  for (const key of ["4", "5", "000"]) await dialog.getByRole("button", { name: key, exact: true }).click();
  await page.getByTestId("save-float").click();
  await expect(page.getByText("Fond de caisse corrigé")).toBeVisible();
  await expect.poll(() => readAmount(page, "expected-cash")).toBe(before - float + 45000);
});

test("une sortie du tiroir est soit une dépense (dans Dépenses), soit un retrait", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  const before = await readAmount(page, "expected-cash");

  // Dépense payée avec la caisse.
  await page.getByTestId("cash-out").click();
  await page.getByTestId("out-expense").click();
  const expenseDialog = page.getByRole("dialog");
  await expenseDialog.getByLabel("Montant (FCFA)").fill("2000");
  await expenseDialog.getByLabel("Description").fill("Lames de rasoir tiroir");
  await expenseDialog.getByRole("button", { name: "Enregistrer la dépense" }).click();
  await expect.poll(() => readAmount(page, "expected-cash")).toBe(before - 2000);

  // Retrait : pas une dépense.
  await page.getByTestId("cash-out").click();
  await page.getByTestId("out-withdrawal").click();
  const withdrawal = page.getByRole("dialog");
  await withdrawal.getByRole("button", { name: "1", exact: true }).click();
  await withdrawal.getByRole("button", { name: "000", exact: true }).click();
  await withdrawal.getByRole("button", { name: "Dépôt en banque" }).click();
  await withdrawal.getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(() => readAmount(page, "expected-cash")).toBe(before - 3000);

  await page.goto("/depenses");
  await expect(page.getByText("Lames de rasoir tiroir").first()).toBeVisible();
  await expect(page.getByText("Dépôt en banque")).toHaveCount(0);
});
