import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("daily calories stay private, update with confirmed servings and show optional target", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/register");
  await page.getByLabel("Email address").fill(`nutrition-${randomUUID()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("cravo test password");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Your name").fill("Student");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Daily calorie target (kcal)").fill("2000");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Electric kettle").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Go to Today" }).click();

  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Nutrition today" }) });
  await expect(card).toBeVisible();
  await expect(card.getByText("No meals logged for this date.")).toBeVisible();
  await expect(card.getByText("2,000 kcal to target")).toBeVisible();

  const recipe = page.locator(".featured-grid").getByRole("button", { name: /Banana kettle oats/i }).first();
  await recipe.click();
  const details = page.getByRole("dialog");
  await details.getByRole("button", { name: "Log this meal" }).click();
  await details.getByLabel("Servings eaten").fill("2");
  await details.getByRole("button", { name: "Confirm meal log" }).click();
  await expect(card.getByText("1 meal logged · estimated nutrition.")).toBeVisible();
  await expect(card.getByRole("progressbar", { name: "Daily calorie target progress" })).not.toHaveAttribute("aria-valuenow", "0");

  await card.getByRole("button", { name: "Edit calorie target" }).click();
  const targetDialog = page.getByRole("dialog", {name:"Daily calorie target"});
  await expect(targetDialog.getByLabel("Daily calorie target (kcal)")).toHaveValue("2000");
  await targetDialog.getByLabel("Daily calorie target (kcal)").fill("1800");
  await targetDialog.getByRole("button", { name: "Save target" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Calorie target saved." })).toBeVisible();
  await page.reload();
  await card.getByRole("button", { name: "Edit calorie target" }).click();
  await expect(targetDialog.getByLabel("Daily calorie target (kcal)")).toHaveValue("1800");
  await targetDialog.getByLabel("Daily calorie target (kcal)").clear();
  await targetDialog.getByRole("button", { name: "Save target" }).click();
  await expect(card.getByRole("button", { name: "Set calorie target" })).toBeVisible();
  await expect(card.getByRole("progressbar")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
