import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("jour d'affluence : ticket, appel du suivant, encaissement depuis la file", async ({ page }) => {
  await login(page, "caisse@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  await page.goto("/file-attente");
  const name = `Client file ${Date.now().toString(36)}`;
  await page.getByTestId("new-ticket").click();
  await page.getByLabel("Nom du client").fill(name);
  await page.getByRole("combobox", { name: "Prestation" }).click();
  await page.getByRole("option", { name: "Brushing" }).click();
  await page.getByRole("combobox", { name: "Coiffeur" }).click();
  await page.getByRole("option", { name: "Awa" }).click();
  await page.getByTestId("create-ticket").click();
  const number = Number(await page.getByTestId("created-number").textContent());
  expect(number).toBeGreaterThan(0);
  await expect(page.getByRole("link", { name: "Imprimer le ticket" })).toHaveAttribute(
    "href",
    /\/ticket-file\/.+\?print=1/,
  );
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("waiting-list")).toContainText(name);

  // Le ticket imprimable affiche le numéro en grand.
  const href = await page.getByRole("link", { name: `Imprimer le ticket ${number}` }).getAttribute("href");
  const ticketPage = await page.context().newPage();
  await ticketPage.goto(href!);
  await expect(ticketPage.locator(".receipt")).toContainText(String(number));
  await expect(ticketPage.locator(".receipt")).toContainText("VOTRE NUMÉRO");
  await ticketPage.close();

  // Awa appelle le suivant : son client demandé passe en cours.
  await page.getByTestId("call-next-Awa").click();
  const awa = page.getByTestId("barber-Awa");
  await expect(awa).toContainText(name);

  // L'écran d'affichage montre le numéro appelé.
  const screen = await page.context().newPage();
  await screen.goto("/affichage-file");
  await expect(screen.getByTestId("display-number")).toHaveText(String(number));
  await screen.close();

  // Encaisser : la caisse s'ouvre avec la prestation et le coiffeur.
  await awa.getByTestId("current-ticket").filter({ hasText: name }).getByRole("link", { name: "Encaisser" }).click();
  await page.waitForURL(/\/caisse/);
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=cart-line]:visible")).toContainText("Brushing");
  await page.locator("[data-testid=method-CASH]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  await page.goto("/file-attente");
  await expect(page.getByText(name).locator("..")).toContainText("Encaissé");
});
