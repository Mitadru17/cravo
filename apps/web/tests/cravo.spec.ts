import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("register, set constraints, log and update meal preferences", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Plan my next meal" }).click();
  await page.getByLabel("Email address").fill(`student-${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("cravo test password");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Your name").fill("Meera");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Allergies and ingredients to avoid").fill("peanut");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Electric kettle").check();
  await page.getByLabel("Usual preparation time").fill("10");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Monthly amount in ₹").fill("3000");
  await page.getByRole("button", { name: "Go to Today" }).click();

  await expect(page.getByRole("heading", { name: "Hi, Meera." })).toBeVisible();
  await expect(page.locator(".today-balance")).toHaveText("₹3,000");
  await page.getByRole("link", { name: "Start check-in" }).click();
  await page.getByLabel("Meal cap").fill("50");
  const answer = page.waitForResponse(response => response.url().endsWith("/api/checkins") && response.ok());
  await page.getByRole("button", { name: "Find my meals" }).click();
  const recommendations = (await (await answer).json()).meals;
  expect(recommendations).toHaveLength(3);
  for (const item of recommendations) {
    expect(item.minutes).toBeLessThanOrEqual(10);
    expect(item.cost).toBeLessThanOrEqual(5000);
    expect(["vegetarian", "vegan"]).toContain(item.diet);
    expect(item.equipment.every((tool: string) => tool === "kettle")).toBeTruthy();
    expect(item.allergens).not.toContain("peanut");
  }
  await page.getByRole("button", { name: "View recipe" }).first().click();
  const details = page.getByRole("dialog");
  await expect(details.getByRole("heading", { name: "Ingredients and estimated cost" })).toBeVisible();
  await expect(details.getByRole("heading", { name: "How to make it" })).toBeVisible();
  await details.getByText("Compare with a local price").click();
  await details.getByLabel("Price you found").fill("50");
  await details.getByRole("button", { name: "Compare prices" }).click();
  await expect(details.getByRole("status")).toContainText("Canteen or mess: ₹50");
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await page.getByRole("button", { name: "View recipe" }).first().click();
  await details.getByRole("button", { name: "Log this meal" }).click();
  await details.getByLabel("Also record actual spending").check();
  await details.getByLabel("Actual amount spent").fill("250");
  await details.getByRole("button", { name: "Confirm meal and expense" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Meal recorded." })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await nav.getByRole("link", { name: "Food budget" }).click();
  await expect(page.locator(".finance-total > strong")).toHaveText("₹2,750");
  await nav.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "Nutrition from logged meals" })).toBeVisible();
  await expect(page.getByText(recommendations[0].name, { exact: true }).first()).toBeVisible();
  await nav.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("combobox", { name: "Diet", exact: true }).selectOption("vegan");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preferences updated." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Diet", exact: true })).toHaveValue("vegan");
  await page.goto("/check-in");
  await page.getByRole("button", { name: "Find my meals" }).click();
  await expect(page.getByRole("heading", { name: "Your meal matches" })).toBeVisible();
  const cards = await page.locator(".recommend-card").count();
  if (cards) {
    await page.getByRole("button", { name: "View recipe" }).first().click();
    await expect(page.getByRole("dialog").getByText("Vegan", { exact: true })).toBeVisible();
  } else {
    await expect(page.getByText("No matching meals")).toBeVisible();
  }
});

test("mobile navigation, recipe search and demo transactions", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await page.getByLabel("Demo profile").selectOption("hostel");
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page.getByText("Demo account · Sample transactions")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hi, Meera." })).toBeVisible();
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(mobile).toBeVisible();
  await mobile.getByRole("link", { name: "Explore" }).click();
  await page.getByRole("searchbox").fill("banana kettle");
  await expect(page.getByRole("button", { name: "View Banana kettle oats" })).toBeVisible();
  await expect(page.getByText("1 recipe · City cost estimates")).toBeVisible();
  await page.getByRole("button", { name: "View Banana kettle oats" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await mobile.getByRole("link", { name: "Budget" }).click();
  await expect(page.getByText("Weekly groceries", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit Weekly groceries" }).click();
  await page.getByLabel("Amount (₹)").fill("650.50");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".ledger-rows").getByText("₹650.5", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete Weekly groceries" }).click();
  await page.getByRole("button", { name: "Delete expense", exact: true }).click();
  await expect(page.getByText("Weekly groceries", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("form errors, unavailable requests and natural-language fallback", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("missing.student@example.com");
  await page.getByLabel("Password").fill("cravo test password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check your email" })).toHaveText("Check your email and password.");
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Ask Cravo" }).click();
  await page.getByRole("button", { name: "High-protein dinner under ₹80" }).click();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator(".reply")).toContainText("meals that fit");
  await expect(page.locator(".conversation .meal-row").first()).toBeVisible();
  await page.getByLabel("Ask Cravo").fill("hello");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator(".reply").last()).toContainText("What should I prioritize?");
});
