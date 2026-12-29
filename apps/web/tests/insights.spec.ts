import { expect, test } from "@playwright/test";

test("visual nutrition and spending controls expose real values and filter transactions", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const nutrition = page.locator("section").filter({has:page.getByRole("heading",{name:"Nutrition today"})});
  await expect(nutrition).toBeVisible();
  await nutrition.getByRole("button",{name:/Carbs/}).click();
  await expect(nutrition.getByRole("button",{name:/Carbs/})).toHaveAttribute("aria-pressed","true");
  await expect(nutrition.getByText(/Carbs: .*g in logged portions/)).toBeVisible();
  await page.getByRole("link",{name:"Open food budget"}).click();
  const categories = page.getByRole("button").filter({hasText:/Groceries/});
  await expect(page.getByRole("img",{name:/Spending by category/})).toBeVisible();
  await categories.first().click();
  await expect(page.getByRole("button",{name:"Clear chart filter"})).toBeVisible();
  await page.getByRole("button",{name:"Clear chart filter"}).click();
  await expect(page.getByRole("button",{name:"Clear chart filter"})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto("/history");
  await expect(page.getByRole("heading",{name:"Nutrition from logged meals"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Log a meal"})).toBeVisible();
  await page.getByRole("button",{name:"Spending",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Spending that day"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Nutrition from logged meals"})).toHaveCount(0);
  await page.getByRole("button",{name:"Nutrition",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Nutrition from logged meals"})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
