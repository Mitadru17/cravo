import { expect, test } from "@playwright/test";

test("Today interprets a natural request and compares the pantry and canteen inline", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  const craving = page.getByRole("textbox", { name: "What are you craving today?" });
  await craving.fill("I have ₹120 and 20 minutes. Suggest something tasty.");
  await page.getByRole("button", { name: "Find meals" }).click();
  await expect(page.getByRole("heading", { name: "Meals for this request" })).toBeVisible();
  await expect(page.locator(".intent-matches .section-heading .chip")).toContainText("20 min");
  const picture = page.locator(".intent-matches img").first();
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await craving.fill("Banana kettle oats under ₹100");
  await page.getByRole("button", { name: "Find meals" }).click();
  const choice = page.locator(".intent-matches article.catalog-card").filter({ hasText: "Banana kettle oats" });
  await expect(choice).toContainText("₹0 checkout");
  await choice.getByText("Compare cooking and ordering", { exact: true }).click();
  await expect(choice.getByRole("region", { name: "Comparison results" })).toContainText("Per serving used₹17.93");
  await expect(choice.getByRole("region", { name: "Comparison results" })).toContainText("Checkout cash₹42");
  await choice.getByRole("button", { name: "View Banana kettle oats" }).click();
  const details = page.getByRole("dialog", { name: "Banana kettle oats" });
  await details.getByRole("button", { name: "Ingredients", exact: true }).click();
  await expect(details.getByText("In your pantry").first()).toBeVisible();
  expect((await page.request.put("/api/food/context", { data: { pincode: "560034" } })).ok()).toBeTruthy();
  await details.getByRole("link", { name: /Plain quick oats/ }).click();
  const ingredient = page.getByRole("dialog", { name: /Plain quick oats/ });
  await expect(ingredient.getByRole("heading", { name: "Nutrition per 100 g" })).toBeVisible();
  await expect(ingredient.getByRole("link", { name: "USDA FoodData Central" })).toBeVisible();
  await ingredient.getByText("Search online grocery packs").click();
  let calls = 0;
  await page.route("**/api/food/packs?*", route => {
    calls += 1;
    return route.fulfill(calls === 1 ? { status: 503, json: { detail: "Online pack lookup is temporarily unavailable." } } :
      { json: [{ id: "test", title: "Plain quick oats", vendor: "Fixture grocer", pack: "500 g", price: 6500,
        paise_per_kg: 13000, available: true, fresh: true, observed_at: new Date().toISOString(),
        url: null, source: "Fixture observation" }] });
  });
  const packSearch = ingredient.getByRole("button", { name: "Search pack prices" });
  await packSearch.click();
  await expect(ingredient.getByRole("alert")).toContainText("temporarily unavailable");
  await packSearch.click();
  await expect(ingredient.getByText("Fixture grocer", { exact: false })).toBeVisible();

});

test("slow catalogue source leaves local cards available and a discovered recipe can be saved", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const external = { id: "mealdb--777", name: "Apple pie", status: "source", saved: false, minutes: null, cost: null,
    image: null, diet: null, cuisine: "British", category: "Dessert", source: "TheMealDB",
    source_url: "https://www.themealdb.com/meal/777", video: null,
    ingredients: [{ id: null, name: "Apple", measure: "2 apples", grams: null, image: null }],
    instructions: ["Prepare the apples."], description: "", servings: null };
  let release: () => void = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  let saved = false;
  await page.route("**/api/food/catalogue?**scope=external**", async route => {
    await wait;
    await route.fulfill({ json: { items: [external], next_offset: null, state: "ready" } });
  });
  await page.route("**/api/food/catalogue/mealdb--777", route => route.fulfill({ json: { ...external, saved } }));
  await page.route("**/api/food/saved/mealdb--777", route => {
    saved = true;
    return route.fulfill({ json: { key: external.id, name: external.name } });
  });
  await page.route("**/api/food/catalogue?**scope=saved**", route => route.fulfill({
    json: { items: saved ? [{ ...external, saved }] : [], next_offset: null },
  }));
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Discover" }).click();
  await page.getByRole("button", { name: "Search recipes" }).click();
  await page.getByRole("dialog", { name: "Search recipes" }).getByRole("searchbox").fill("apple");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("button", { name: /View .*apple/i }).first()).toBeVisible();
  await expect(page.getByRole("status", { name: "Looking for more recipes" })).toBeVisible();
  release();
  await page.getByRole("button", { name: "View Apple pie" }).click();
  const dish = page.getByRole("dialog", { name: "Apple pie" });
  await expect(dish.getByText(/nutrition and dietary suitability are unverified/)).toBeVisible();
  await dish.getByRole("button", { name: "Ingredients", exact: true }).click();
  await expect(dish.getByText("2 apples")).toBeVisible();
  await dish.getByRole("button", { name: "Overview", exact: true }).click();
  await dish.getByRole("button", { name: "Save recipe" }).click();
  await expect(dish.getByRole("button", { name: "Saved recipe" })).toBeVisible();
  await dish.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Today" }).click();
  await page.getByRole("textbox", { name: "What are you craving today?" }).fill("Show my saved recipes.");
  await page.getByRole("button", { name: "Find meals" }).click();
  await page.getByRole("link", { name: "Open saved recipes" }).click();
  await expect(page.getByRole("link", { name: "Saved", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "View Apple pie" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


test("private recipe and meal planning steppers preserve fields on Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  await nav.getByRole("link", { name: "Discover" }).click();
  await page.getByRole("button", { name: "Add recipe" }).click();
  const editor = page.getByRole("dialog", { name: "Add your recipe" });
  await editor.getByLabel("Recipe name").fill("Crisp cucumber plate");
  await editor.getByLabel("Servings").fill("2");
  await editor.getByRole("button", { name: "Continue" }).click();
  await editor.getByLabel("Ingredients and quantities").fill("200 g cucumber");
  await editor.getByLabel("Cooking steps").fill("Slice cucumber.");
  await editor.getByRole("button", { name: "Back" }).click();
  await expect(editor.getByLabel("Servings")).toHaveValue("2");
  await editor.getByRole("button", { name: "Continue" }).click();
  await expect(editor.getByLabel("Ingredients and quantities")).toHaveValue("200 g cucumber");
  await editor.getByRole("button", { name: "Save to my recipes" }).click();
  const recipe = page.getByRole("dialog", { name: "Crisp cucumber plate" });
  await expect(recipe.getByRole("button", { name: "Saved recipe" })).toBeVisible();
  await recipe.getByRole("button", { name: "Close dialog" }).click();
  await nav.getByRole("link", { name: "Plan" }).click();
  await page.getByRole("button", { name: "Find a recipe" }).click();
  const picker = page.getByRole("dialog", { name: "Find a recipe" });
  await picker.getByRole("searchbox").fill("Banana kettle oats");
  await picker.getByRole("button", { name: "Banana kettle oats", exact: true }).click();
  await page.getByRole("button", { name: "Continue to schedule" }).click();
  await page.getByLabel("Servings").fill("2");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Continue to schedule" }).click();
  await expect(page.getByLabel("Servings")).toHaveValue("2");
  await page.getByRole("button", { name: "Save planned meal" }).click();
  await expect(page.getByText(/dinner · 2 serving/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
