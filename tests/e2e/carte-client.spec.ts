import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("forfait payé avec la 1re coupe : séance comptée, lien client et correction", async ({ page, browser }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.goto("/clients?q=Coumba");
  await page
    .getByRole("link", { name: /Coumba Diop/ })
    .first()
    .click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/);
  const clientUrl = page.url();
  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);

  // Coupe puis forfait : la coupe passe d'office sur le forfait acheté.
  await page.getByTestId("service-tile").filter({ hasText: "Brushing" }).first().click();
  await page.getByRole("tab", { name: "Forfaits" }).click();
  await page.getByTestId("plan-tile").filter({ hasText: "Forfait 6 coiffures" }).click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=use-new-card]:visible").first()).toHaveAttribute("aria-pressed", "true");
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await expect(page.locator("[data-testid=cart-total]:visible")).toContainText("20");
  await page.locator("[data-testid=method-CASH]:visible").click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  // Fiche client : la nouvelle carte (la plus récente, en premier) affiche 5 séances sur 6.
  await page.goto(clientUrl);
  const card = page.getByTestId("customer-card").first();
  await expect(card).toContainText("5 / 6 séances restantes");

  // Lien personnel envoyé par WhatsApp.
  await card.getByTestId("share-card").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("img", { name: "QR code du forfait" })).toBeVisible();
  const href = await dialog.getByRole("link", { name: /WhatsApp/ }).getAttribute("href");
  const link = decodeURIComponent(href!).match(/https?:\/\/\S+\/carte\/[0-9a-f]{32}/)![0];
  await page.keyboard.press("Escape");

  // Le client ouvre le lien sans compte.
  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  await pub.goto(link);
  await expect(pub.getByTestId("shared-remaining")).toHaveText("5");
  await expect(pub.getByText("Brushing")).toBeVisible();

  // Correction manuelle par le patron.
  await card.getByTestId("adjust-card").click();
  const adjust = page.getByRole("dialog");
  // Le patron raisonne en séances faites : 2 faites sur 6, il en reste 4.
  await adjust.getByLabel("Séances déjà faites").fill("1");
  await adjust.getByTestId("save-card-adjust").click();
  await expect(adjust.getByText("C'est déjà le nombre enregistré.")).toBeVisible();
  await adjust.getByLabel("Séances déjà faites").fill("2");
  await expect(adjust.getByTestId("card-remaining-preview")).toHaveText("Il restera 4 séances au client.");
  await adjust.getByLabel("Motif (facultatif)").fill("Coupe offerte oubliée");
  await adjust.getByTestId("save-card-adjust").click();
  await expect(page.getByTestId("card-adjustments").first()).toContainText("Coupe offerte oubliée");
  await expect(card).toContainText("4 / 6 séances restantes");

  // Sans motif, l'enregistrement passe aussi.
  await card.getByTestId("adjust-card").click();
  await expect(adjust.getByLabel("Séances déjà faites")).toHaveValue("2");
  await adjust.getByLabel("Séances déjà faites").fill("3");
  await adjust.getByTestId("save-card-adjust").click();
  await expect(card).toContainText("3 / 6 séances restantes");
  await expect(page.getByTestId("card-adjustments").first()).toContainText("Correction manuelle");
  await pub.reload();
  await expect(pub.getByTestId("shared-remaining")).toHaveText("3");
  await visitor.close();
});
