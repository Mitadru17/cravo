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

test("confirmed expense changes the visible dashboard ring and accessible percentage", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.setViewportSize({width:1366,height:768});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const ring=page.getByRole("progressbar",{name:"Food budget used"});
  await expect(ring).toBeVisible();
  const before=Number(await ring.getAttribute("aria-valuenow"));
  const arc=ring.locator("g circle").first();
  const arcLength=()=>arc.evaluate(element=>Number.parseFloat(getComputedStyle(element).strokeDasharray));
  await expect.poll(arcLength).toBeGreaterThan(0);
  await page.getByRole("button",{name:"Log expense"}).click();
  const expense=page.getByRole("dialog",{name:"Record an expense"});
  await expense.getByLabel("Amount (₹)").fill("100");
  await expense.getByLabel("What did you buy?").fill("Chart confirmation test");
  await expense.getByRole("button",{name:"Record expense"}).click();
  await expect.poll(async()=>Number(await ring.getAttribute("aria-valuenow"))).toBeGreaterThan(before);
  const after=Number(await ring.getAttribute("aria-valuenow"));
  await expect.poll(arcLength).toBeGreaterThan((after-.6)/100*2*Math.PI*51);
});

test("macro selectors highlight the correct arc, with fibre contained inside carbohydrates", async ({page})=>{
  await page.setViewportSize({width:1366,height:768});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const nutrition=page.locator("section").filter({has:page.getByRole("heading",{name:"Nutrition today"})});
  const ring=nutrition.getByRole("img",{name:/Macro distribution by logged grams/});
  await expect(ring).toBeVisible();
  await nutrition.getByRole("button",{name:/Carbs/}).click();
  await expect(ring).toHaveAccessibleName(/Selected Carbs:/);
  await expect(ring.locator('[data-segment="carbs"]')).toHaveAttribute("data-selected","true");
  await expect(ring.locator('[data-segment="fibre"]')).toHaveAttribute("data-selected","true");
  await expect(ring.locator('[data-segment="fat"]')).toHaveAttribute("data-selected","false");
  await nutrition.getByRole("button",{name:/Fibre/}).click();
  await expect(ring).toHaveAccessibleName(/Selected Fibre:/);
  await expect(ring.locator('[data-segment="carbs"]')).toHaveAttribute("data-selected","false");
  await expect(ring.locator('[data-segment="fibre"]')).toHaveAttribute("data-selected","true");
  await expect.poll(()=>ring.locator('[data-segment="fibre"]').evaluate(el=>Number.parseFloat(getComputedStyle(el).strokeWidth))).toBeGreaterThan(12);
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("settings recover from a failed resource request without leaving the page",async({page})=>{
  let failed=false;
  await page.route("**/api/food/preferences",route=>{
    if(route.request().method()==="GET"&&!failed){failed=true;return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({detail:"Temporary interruption"})});}
    return route.continue();
  });
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await page.getByRole("link",{name:"Profile settings"}).click();
  await page.getByRole("button",{name:"Food & taste"}).click();
  await expect(page.getByRole("alert").filter({hasText:"Temporary interruption"})).toBeVisible();
  await page.getByRole("button",{name:"Retry food preferences"}).click();
  await expect(page.getByRole("group",{name:"Favorite cuisines"})).toBeVisible();
});

test("calorie number fits inside the larger ring at desktop and mobile widths; budget ring is selectable",async({page})=>{
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const budget=page.locator(".today-budget");
  await expect(budget.getByRole("progressbar",{name:"Food budget used"})).toBeVisible();
  await budget.getByRole("button",{name:"Remaining",exact:true}).click();
  await expect(budget.getByRole("progressbar",{name:"Food budget remaining"})).toBeVisible();
  await budget.getByRole("button",{name:"Used",exact:true}).click();
  await expect(budget.getByRole("progressbar",{name:"Food budget used"})).toBeVisible();
  const calories=page.getByRole("progressbar",{name:"Daily calorie target progress"});
  await expect(calories).toBeVisible();
  await page.getByRole("button",{name:"Show remaining",exact:true}).click();
  await expect(page.getByRole("progressbar",{name:"Remaining daily calorie target"})).toBeVisible();
  await page.getByRole("button",{name:"Show logged",exact:true}).click();
  await expect(calories).toBeVisible();
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:768});
    await expect.poll(()=>calories.evaluate(el=>{
      const rect=el.getBoundingClientRect();const cx=rect.left+rect.width/2;const cy=rect.top+rect.height/2;
      const interior=Math.min(rect.width,rect.height)*.35;
      return [...el.querySelectorAll("strong,small")].every(label=>{
        const r=label.getBoundingClientRect();
        return [[r.left,r.top],[r.right,r.top],[r.left,r.bottom],[r.right,r.bottom]].every(([x,y])=>Math.hypot(x-cx,y-cy)<=interior+2);
      });
    })).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
