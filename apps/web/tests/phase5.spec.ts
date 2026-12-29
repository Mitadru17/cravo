import { expect, test } from "@playwright/test";

test("a genuine screenshot OCR review imports food and spending once", async ({ page, context }) => {
  test.setTimeout(65000);
  const source = await context.newPage();
  await source.setViewportSize({ width: 900, height: 620 });
  await source.setContent(`<body style="background:#fff;color:#111;font:28px monospace;padding:26px">
  <pre style="white-space:pre;line-height:1.6">BLINKIT
Order ID: GROCER50015

Plain oats 500 g        95.00
Bananas 2 x 150 g       40.00
Tata salt 100 g         10.00
Laundry detergent 1 kg 160.00

Amount paid             325.00
Delivery fee             20.00</pre></body>`);
  const image = await source.screenshot();
  await source.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Pantry" }).click();
  await page.getByRole("link", { name: "Add groceries" }).click();
  await page.getByRole("button", { name: /Order screenshots/ }).click();
  await page.getByLabel("Choose files").setInputFiles({ name: "fixture-order.png", mimeType: "image/png", buffer: image });
  const extraction = page.waitForResponse(response => response.url().endsWith("/api/food/inventory/preview"));
  await page.getByRole("button", { name: "Read receipt" }).click();
  expect((await extraction).ok()).toBeTruthy();
  const oats = page.locator(".review-row").filter({ hasText: "Plain oats" });
  await expect(oats.getByLabel("Quantity", { exact: true })).toHaveValue("500");
  await oats.getByLabel("Quantity", { exact: true }).fill("450");
  await page.locator(".review-row").filter({ hasText: /Bananas/i }).getByLabel("Quantity", { exact: true }).fill("300");
  await page.locator(".review-row").filter({ hasText: /Tata salt/i }).getByLabel("Quantity", { exact: true }).fill("100");
  const household = page.locator(".review-row").filter({ hasText: /Laundry detergent/i });
  await expect(household.getByRole("checkbox", { name: /Include Laundry detergent/i })).not.toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("I purchased and kept the included items.").check();
  await page.getByLabel("What should Cravo update?").selectOption("both");
  await expect(page.getByLabel("Confirmed food expense")).toHaveValue("145");
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(page.locator(".pantry-list")).toContainText("450 g");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const expenses = await page.request.get("/api/expenses");
  expect((await expenses.json()).filter((row: { label: string; amount: number }) => row.label === "Blinkit" && row.amount === 14500)).toHaveLength(1);
  await page.getByRole("link", { name: "Add groceries" }).click();
  await page.getByRole("button", { name: /Order screenshots/ }).click();
  await page.getByLabel("Choose files").setInputFiles({ name: "fixture-order.png", mimeType: "image/png", buffer: image });
  await page.getByRole("button", { name: "Read receipt" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /already been imported/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
});

test("Dadi routes to the receipt flow and keeps character controls working with denied permissions", async ({ page, context }) => {
  await context.clearPermissions();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition: (_: PositionCallback, deny: PositionErrorCallback) => deny({ code: 1 } as GeolocationPositionError),
    } });
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: undefined });
    Object.defineProperty(Notification, "requestPermission", { configurable: true, value: async () => "denied" });
  });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page.locator(".dadi-dock [data-dadi-state=greeting] img")).toBeVisible();
  await page.getByRole("button", { name: "Use microphone" }).click();
  await expect(page.locator(".intent-voice")).toContainText("Voice input is unavailable");
  await page.getByRole("textbox", { name: "What are you craving today?" }).fill("Scan this grocery bill");
  await page.getByRole("button", { name: "Find meals" }).click();
  await expect(page.locator(".dadi-dock [data-dadi-state=point_right]")).toBeVisible();
  await page.getByRole("link", { name: "Open grocery scanner" }).click();
  await expect(page.getByRole("heading", { name: "Add your groceries" })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Change shopping location" }).first().click();
  const location = page.getByRole("dialog", {name:"Shopping location"});
  await location.getByRole("button", { name: "Use my current location" }).click();
  await expect(location.getByRole("alert")).toContainText("Location permission is off");
  await location.getByRole("textbox", {name:"Delivery pincode"}).fill("560034");
  await location.getByRole("button", {name:"Save location"}).click();
  await expect(location).toHaveCount(0);
  await page.getByRole("button", { name: "Privacy & Dadi" }).click();
  await page.getByRole("button", { name: "Enable browser alerts" }).click();
  await expect(page.getByRole("status").filter({ hasText: "In-app reminders remain available" })).toBeVisible();
  await page.getByLabel("Appearance").selectOption("hidden");
  await expect(page.locator(".dadi-dock")).toHaveCount(0);
});

test("a confirmed pantry-only plan consumes the same stock only once across days without charging", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Plan" }).click();
  const before = await (await page.request.get("/api/expenses")).json();
  await page.getByRole("button", { name: "Suggest a plan" }).click();
  await page.getByLabel("Plan for").selectOption("3");
  await page.getByRole("button", { name: "Use the pantry" }).click();
  await page.getByLabel("Meal", { exact: true }).selectOption("dinner");
  await page.getByRole("button", { name: "Preview plan" }).click();
  await expect(page.getByRole("heading", { name: "Suggested meals" })).toBeVisible();
  await expect(page.getByText("Pantry covered").first()).toBeVisible();
  await page.getByRole("button", { name: "Confirm plan" }).click();
  await expect(page.getByText("Meal plan saved.")).toBeVisible();
  const planned = page.locator(".calendar-row").first();
  await planned.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(planned.getByRole("button", { name: "Unlock" })).toBeVisible();
  expect(await (await page.request.get("/api/expenses")).json()).toEqual(before);
});
