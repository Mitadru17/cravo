import { expect, test } from "@playwright/test";

test("Today shortcut submits directly and shows distinct quick choices",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await page.getByText("Adjust preferences",{exact:true}).click();
  await page.getByLabel("Meal cap (₹)").fill("500");
  const request=page.waitForRequest(r=>r.url().endsWith("/api/food/decide")&&r.method()==="POST");
  const response=page.waitForResponse(r=>r.url().endsWith("/api/food/decide")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Quick and easy",exact:true}).click();
  expect((await request).postDataJSON()).toMatchObject({message:"Something quick and easy",cap:50000});
  const result=await (await response).json();
  expect(result.requested_cap).toBe(50000);
  await expect(page.getByRole("heading",{name:"Meals for this request"})).toBeVisible();
  const choices=page.locator(".intent-matches .catalog-card-main");
  expect(await choices.count()).toBeGreaterThanOrEqual(2);
  const names=await choices.evaluateAll(items=>items.map(item=>item.getAttribute("aria-label")));
  expect(new Set(names).size).toBe(names.length);
  if(result.cap<result.requested_cap) await expect(page.getByRole("link",{name:"View budget limits"})).toBeVisible();
  const repeat=page.waitForRequest(r=>r.url().endsWith("/api/food/decide")&&r.method()==="POST");
  await page.getByRole("button",{name:"Quick and easy",exact:true}).click();
  expect((await repeat).postDataJSON().cap).toBe(50000);
});
