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

test("payer plus tard : la vente reste en attente puis est soldée", async ({ page, browser }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.goto("/clients?q=Mame");
  await page.locator("main a[href^='/clients/']").first().click();
  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);

  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  const card = page.locator("[data-testid=use-card]:visible", { hasText: /Réglé|forfait/i });
  if (await card.count()) await card.first().click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=checkout-later]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toContainText("En attente");
  await page.getByRole("link", { name: /Transaction/ }).click();

  await expect(page.getByText("En attente de paiement").first()).toBeVisible();

  // Le patron voit ce que le client doit dans la comptabilité.
  const boss = await browser.newContext();
  const bossPage = await boss.newPage();
  await login(bossPage, "proprietaire@salon.demo");
  await bossPage.goto("/comptabilite");
  await expect(bossPage.getByTestId("receivables")).toContainText("Mame");
  await expect(bossPage.getByTestId("receivables-total")).not.toContainText(/^0\s/);
  // Compte de résultat : le chiffre d'affaires les compte, mais ils ne sont pas de l'argent encaissé.
  await expect(bossPage.getByTestId("income-unpaid")).not.toContainText(/\b0\s*FCFA/);
  await expect(bossPage.getByTestId("income-unpaid")).toContainText("pas encore payé");
  await boss.close();

  await page.getByRole("button", { name: /Encaisser le reste/ }).click();
  await page.getByRole("button", { name: /^Encaisser \d/ }).click();
  await expect(page.getByText("En attente de paiement")).toHaveCount(0);
  await expect(page.getByText("Payée").first()).toBeVisible();

  await page.goto("/ventes?status=UNPAID");
  await expect(page.getByText("Aucune transaction")).toBeVisible();
});

test("la comptabilité affiche le reste en caisse", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/comptabilite");
  await expect(page.getByTestId("cash-remaining")).toContainText("Reste en caisse");
});

test("dépense oubliée : date passée possible depuis la caisse", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/depenses");
  await page.getByRole("button", { name: /Nouvelle dépense/ }).click();
  const y = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar" }).format(new Date(Date.now() - 2 * 86400000));
  await page.fill("#x-date", y);
  await expect(page.getByTestId("expense-backdated")).toBeVisible();
  await page.fill("#x-amount", "1500");
  await page.getByRole("button", { name: /Enregistrer la dépense/ }).click();
  await expect(page.getByText("Dépense enregistrée").first()).toBeVisible();
});
