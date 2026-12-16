import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

/** « Tes parrainages : 3 amis venus » → 3 ; « aucun ami venu » → 0. */
const countOf = (text: string | null) => Number(text?.match(/(\d+) amis? venus?/)?.[1] ?? 0);

test("parrainage : inscription par le lien, 1re coupe payée, un tampon chacun", async ({ page }) => {
  const suffix = String(Date.now()).slice(-6);
  const filleul = `Filleul${suffix}`;

  // 1. Lien de parrainage et carte de Ndeye Fatou (la marraine), depuis sa fiche.
  await login(page, "proprietaire@salon.demo");
  await page.goto("/clients?q=Ndeye");
  await page
    .getByRole("link", { name: /Ndeye Fatou Gueye/ })
    .first()
    .click();
  const referralLink = await page.getByTestId("referral-link").getAttribute("href");
  expect(referralLink).toMatch(/\/fidelite\/rejoindre\/[0-9a-f-]{36}\?parrain=[0-9a-f]{10}$/);
  const cardHref = await page.getByTestId("loyalty-whatsapp").getAttribute("href");
  const parrainCard = decodeURIComponent(cardHref ?? "").match(/https?:\/\/\S+\/fidelite\/[0-9a-f]{32}/)?.[0];
  expect(parrainCard).toBeTruthy();

  // 2. Carte de la marraine : bouton de partage et compteur avant.
  await page.context().clearCookies();
  await page.goto(parrainCard!);
  await expect(page.getByTestId("referral-share")).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
  const before = countOf(await page.getByTestId("referral-count").textContent());

  // 3. L'ami s'inscrit par le lien.
  await page.goto(referralLink!);
  await expect(page.getByTestId("join-invited-by")).toContainText("Invité par Ndeye Fatou");
  await page.fill("#j-first", filleul);
  await page.fill("#j-phone", `76 1${suffix.slice(0, 2)} ${suffix.slice(2, 4)} ${suffix.slice(4, 6)}`);
  await page.getByTestId("join-submit").click();
  await page.waitForURL(/\/fidelite\/[0-9a-f]{32}$/);
  const filleulCard = page.url();

  // 4. Sa 1re coupe, payée à la caisse.
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.goto(`/clients?q=${filleul}`);
  await page
    .getByRole("link", { name: new RegExp(filleul) })
    .first()
    .click();
  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);
  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=pos-loyalty]:visible")).toContainText("1re visite : +1 tampon parrainage");
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  // 5. Le filleul a 2 tampons (sa coupe + le parrainage) ; la marraine compte un ami de plus.
  await page.context().clearCookies();
  await page.goto(filleulCard);
  await expect(page.locator("[data-testid=stamp-grid] [data-filled=true]")).toHaveCount(2);
  await page.goto(parrainCard!);
  const after = before + 1;
  await expect(page.getByTestId("referral-count")).toContainText(after === 1 ? "1 ami venu" : `${after} amis venus`);
});
