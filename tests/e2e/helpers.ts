import { expect, type Page } from "@playwright/test";

export const PASSWORD = "demo1234";

export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** Ouvre la caisse du jour si elle est fermée. */
export async function ensureRegisterOpen(page: Page) {
  const open = page.getByTestId("open-register");
  if (await open.isVisible().catch(() => false)) {
    await open.click();
    await expect(open).toBeHidden();
  }
}

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1200) < 1024;

/** Montant affiché (ex. « 87 000 FCFA ») → entier. */
export async function readAmount(page: Page, testId: string) {
  const text = (await page.getByTestId(testId).textContent()) ?? "";
  return Number(text.replace(/\D/g, ""));
}
