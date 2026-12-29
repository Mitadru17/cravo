import { expect, test } from "@playwright/test";

test("expense form records and edits quick amounts, category, and local calendar date", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("link", { name: "Open food budget" }).click();
  await page.getByRole("button", { name: "Add expense" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Amount (₹)")).toBeFocused();
  await dialog.getByRole("button", { name: "₹100", exact: true }).click();
  await expect(dialog.getByLabel("Amount (₹)")).toHaveValue("100");
  await dialog.getByRole("radio", { name: "Delivery" }).check();
  await dialog.getByLabel("What did you buy?").fill("Test lunch");
  const date = dialog.getByRole("button", { name: /Choose expense date/ });
  await date.click();
  const calendar = dialog.getByRole("application", { name: "Expense date calendar" });
  await expect(calendar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect(date).toBeFocused();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Today", exact: true }).click();
  const today = await dialog.locator('input[name="day"]').inputValue();
  await dialog.getByRole("button", { name: "Yesterday", exact: true }).click();
  expect((await dialog.locator('input[name="day"]').inputValue()) < today).toBe(true);
  await date.click();
  await expect(calendar).toBeVisible();
  // The date picker is keyboard operable; select yesterday's focused date.
  await page.keyboard.press("Enter");
  await expect(calendar).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Today", exact: true }).click();
  await dialog.getByRole("button", { name: "Record expense" }).click();
  await expect(page.getByText("Test lunch", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit Test lunch" }).click();
  await expect(dialog.getByRole("radio", { name: "Delivery" })).toBeChecked();
  await expect(dialog.getByLabel("Amount (₹)")).toHaveValue("100");
  await expect(dialog.locator('input[name="day"]')).toHaveValue(today);
  await dialog.getByLabel("Amount (₹)").fill("125.50");
  await dialog.getByRole("radio", { name: "Canteen" }).check();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Test lunch", { exact: true })).toBeVisible();
  const rows = await (await page.request.get("/api/expenses")).json();
  expect(rows.filter((row: { label: string }) => row.label === "Test lunch")).toMatchObject([
    { amount: 12550, category: "Canteen", day: today },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
