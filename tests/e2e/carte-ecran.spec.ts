import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("le client garde sa carte : icône propre à la carte et mode d'emploi", async ({ page, browser }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/clients?q=Coumba");
  await page
    .getByRole("link", { name: /Coumba Diop/ })
    .first()
    .click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/);
  const href = await page.getByTestId("loyalty-whatsapp").getAttribute("href");
  const path = decodeURIComponent(href!).match(/\/fidelite\/[0-9a-f]{32}/)![0];

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  await pub.goto(path);

  // L'icône ajoutée à l'écran d'accueil doit ouvrir la carte, pas la caisse.
  const links = pub.locator('link[rel="manifest"]');
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", `${path}/manifest.webmanifest`);
  const res = await pub.request.get(`${path}/manifest.webmanifest`);
  expect(await res.json()).toMatchObject({ start_url: path, scope: path, display: "standalone" });
  expect((await pub.request.get(`/fidelite/${"0".repeat(32)}/manifest.webmanifest`)).status()).toBe(404);

  await pub.getByTestId("keep-card").click();
  await expect(pub.getByTestId("keep-card-help")).toContainText("écran d’accueil");
  await visitor.close();
});
