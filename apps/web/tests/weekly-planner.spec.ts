import { expect, test } from "@playwright/test";

test("weekly planner defaults to all meals in the budget and exports confirmed calendar events", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await page.getByLabel("Demo profile").selectOption("nonveg");
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto("/plan");
  await page.getByRole("button", { name: "Suggest a plan" }).click();
  await expect(page.getByRole("combobox", { name: "Meal", exact: true })).toHaveValue("all");
  await expect(page.getByText(/Budget: .*remaining/)).toBeVisible();
  const response = page.waitForResponse(result => result.url().endsWith("/api/food/planning/preview") && result.ok());
  await page.getByRole("button", { name: "Preview plan" }).click();
  const draft = await (await response).json();
  expect(draft.meals.length).toBeGreaterThanOrEqual(3);
  expect(new Set(draft.meals.map((row: { slot: string }) => row.slot))).toEqual(new Set(["breakfast","lunch","dinner"]));
  await expect(page.getByRole("heading", { name: "Suggested meals" })).toBeVisible();
  expect(draft.end <= draft.budget_period.ends).toBe(true);
  await page.getByRole("button", { name: "Confirm plan" }).click();
  await expect(page.getByText("Meal plan saved.", { exact: true })).toBeVisible();
  const exportLink = page.getByRole("link", { name: "Download calendar reminders" });
  await expect(exportLink).toBeVisible();
  const calendar = await page.request.get((await exportLink.getAttribute("href"))!);
  expect(calendar.ok()).toBeTruthy();
  expect(calendar.headers()["content-type"]).toContain("text/calendar");
  expect((await calendar.text()).match(/BEGIN:VEVENT/g)?.length).toBe(draft.meals.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
