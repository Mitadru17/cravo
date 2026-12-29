import { expect, test } from "@playwright/test";

test("Today shortcut submits directly and shows distinct quick choices",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const request=page.waitForRequest(r=>r.url().endsWith("/api/food/decide")&&r.method()==="POST");
  await page.getByRole("button",{name:"Quick and easy",exact:true}).click();
  expect((await request).postDataJSON().message).toBe("Something quick and easy");
  await expect(page.getByRole("heading",{name:"Meals for this request"})).toBeVisible();
  const choices=page.locator(".intent-matches .catalog-card-main");
  expect(await choices.count()).toBeGreaterThanOrEqual(2);
  const names=await choices.evaluateAll(items=>items.map(item=>item.getAttribute("aria-label")));
  expect(new Set(names).size).toBe(names.length);
});
