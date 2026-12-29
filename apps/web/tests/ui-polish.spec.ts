import { expect, test } from "@playwright/test";

test("landing explains the meal workflow and stays usable on small screens", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Good food.");
  await expect(page.getByRole("heading", { name: "Three small steps to a better food day." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plan my next meal", exact: true })).toHaveAttribute("href", "/register");
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login");
  const icon = await page.locator('link[rel="icon"]').first().getAttribute("href");
  expect(icon).toBeTruthy();
  const iconReply = await page.request.get(icon!);
  expect(iconReply.ok()).toBeTruthy();
  expect(iconReply.headers()["content-type"]).toContain("image/");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await expect(page.getByRole("link", { name: "Plan my next meal", exact: true })).toBeVisible();
  }
  await page.getByRole("heading", { name: "Real ideas for everyday meals." }).scrollIntoViewIfNeeded();
  const photos = page.locator(".landing-dishes img");
  await expect(photos).toHaveCount(3);
  await expect.poll(() => photos.evaluateAll(elements => elements.every(el => (el as HTMLImageElement).naturalWidth > 0))).toBeTruthy();
});
