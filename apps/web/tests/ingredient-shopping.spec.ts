import {expect,test} from "@playwright/test";

test("known ingredient shortages offer both online packs and local kirana with the same missing quantity",async({page})=>{
  expect((await page.request.post("/api/auth/demo")).ok()).toBeTruthy();
  await page.goto("/recipes?recipe=masoor-dal-and-rice");
  const dish=page.getByRole("dialog",{name:/Masoor dal and rice/i});
  await dish.getByRole("button",{name:"Ingredients",exact:true}).click();
  const missing=dish.locator(".ingredient-card").filter({hasText:/Missing \d+(?:\.\d+)? g/}).first();
  await expect(missing).toBeVisible();
  const online=missing.getByRole("link",{name:"Compare online packs",exact:true});
  const local=missing.getByRole("link",{name:"Find nearby kirana",exact:true});
  await expect(online).toBeVisible();
  await expect(local).toBeVisible();
  const a=new URL((await online.getAttribute("href"))!,"http://localhost");
  const b=new URL((await local.getAttribute("href"))!,"http://localhost");
  expect(a.pathname).toBe("/compare");
  expect(b.pathname).toBe("/markets");
  expect(b.searchParams.get("q")).toBe(a.searchParams.get("q"));
  expect(b.searchParams.get("required_g")).toBe(a.searchParams.get("required_g"));
  const visibleShortage=Number((await missing.innerText()).match(/Missing (\d+(?:\.\d+)?) g/)?.[1]);
  expect(Number(b.searchParams.get("required_g"))).toBe(Math.ceil(visibleShortage));
  await local.click();
  await expect(page).toHaveURL(/\/markets\?/);
  await expect(dish).toHaveCount(0);
});
