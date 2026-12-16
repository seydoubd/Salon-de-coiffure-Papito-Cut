import { expect, test } from "@playwright/test";
import { isMobile, login } from "./helpers";

test("relances : un client absent est relancé puis disparaît de la liste", async ({ page, context }) => {
  // Aucun appel réel à WhatsApp pendant le test.
  await context.route("https://wa.me/**", (route) => route.fulfill({ contentType: "text/html", body: "WhatsApp" }));
  await login(page, "caisse@salon.demo");
  await page.goto("/relances");

  const first = isMobile(page) ? "Yacine" : "Astou";
  const row = page.getByTestId("reminder-row").filter({ hasText: first });
  await expect(row).toContainText("45 jours");
  await expect(row).toContainText("0/10");
  const link = row.getByTestId("reminder-whatsapp");
  const href = (await link.getAttribute("href")) ?? "";
  expect(href).toMatch(/^https:\/\/wa\.me\/22176/);
  expect(decodeURIComponent(href)).toContain(`Salut ${first}, `);
  expect(decodeURIComponent(href)).toMatch(/0\/10.*plus que 10 .*\/fidelite\/[0-9a-f]{32}/);

  const popup = context.waitForEvent("page");
  await link.click();
  await (await popup).close();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "À relancer", exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
});
