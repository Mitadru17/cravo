import { expect, test } from "@playwright/test";

test("food budget updates do not refetch prices or block Compare navigation", async ({ page }) => {
  expect((await page.request.post("/api/auth/demo")).ok()).toBeTruthy();
  let menuRequests = 0;
  let savedRequests = 0;
  await page.route("**/api/food/commerce/food-web?*", async route => {
    menuRequests++;
    await route.fulfill({json:{items:[{
      title:"Butter Chicken", vendor:"Magicpin", price:15000, restaurant:"Test Kitchen", area:"Rajarajeshwari Nagar",
      url:"https://magicpin.in/", source:"indexed", checked_at:"2026-12-29"
    }]}});
  });
  await page.route("**/api/food/commerce/prepared?*", async route => {
    if(new URL(route.request().url()).searchParams.has("q")) savedRequests++;
    await route.fulfill({json:{items:[],swiggy_status:"approval_required"}});
  });
  await page.goto("/compare?mode=prepared");
  const nav = page.getByRole("navigation",{name:"Compare modes"});
  await page.getByRole("button",{name:"Search dishes or restaurants"}).click();
  const dialog = page.getByRole("dialog",{name:"Search dishes or restaurants"});
  await dialog.getByRole("searchbox").fill("Butter Chicken");
  await dialog.getByRole("button",{name:"Show results"}).click();
  await expect(page).toHaveURL(/q=Butter\+Chicken/);
  await expect(page.getByRole("region",{name:"Restaurant prices"})).toBeVisible();
  await expect.poll(()=>savedRequests).toBe(1);
  await page.getByRole("spinbutton",{name:"Budget (₹)"}).fill("250");
  await page.getByRole("button",{name:"Apply budget"}).click();
  await expect(page).toHaveURL(/cap=250/);
  await expect(page.getByRole("region",{name:"Restaurant prices"})).toContainText("up to ₹250");
  expect(menuRequests).toBe(1);
  expect(savedRequests).toBe(1);

  // A different Compare tab should not need another server component request.
  let compareRsc = 0;
  await page.route(url=>url.pathname==="/compare" && url.searchParams.has("_rsc"),route=>{
    compareRsc++;
    return route.abort();
  });
  await nav.getByRole("link",{name:"Cook or order",exact:true}).click();
  await expect(page).toHaveURL(/mode=meal$/);
  await expect(nav.getByRole("link",{name:"Cook or order",exact:true})).toHaveAttribute("aria-current","page");
  await nav.getByRole("link",{name:"Groceries",exact:true}).click();
  await expect(page).toHaveURL(/\/compare$/);
  await expect(page.getByRole("heading",{name:"Compare your groceries"})).toBeVisible();
  expect(compareRsc).toBe(0);
  await page.goBack();
  await expect(nav.getByRole("link",{name:"Cook or order",exact:true})).toHaveAttribute("aria-current","page");
  await page.goBack();
  await expect(page.getByRole("spinbutton",{name:"Budget (₹)"})).toHaveValue("250");
  await nav.getByRole("link",{name:"Local markets",exact:true}).click();
  await expect(page).toHaveURL(/\/markets$/);
  await expect(page.getByRole("heading",{name:"Local food places"})).toBeVisible();
});
