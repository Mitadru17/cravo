import { expect, test } from "@playwright/test";

test("offline demo renders local data without requesting external assets",async({page,baseURL})=>{
  test.skip(process.env.NEXT_PUBLIC_CRAVO_OFFLINE!=="1","Requires offline frontend build");
  const origin=new URL(baseURL!).origin;
  const external:string[]=[];
  await page.route("**/*",route=>{
    const url=route.request().url();
    if(url.startsWith("http")&&new URL(url).origin!==origin) {external.push(url);return route.abort();}
    return route.continue();
  });
  await page.goto("/demo");
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await page.getByRole("button",{name:"Open demo"}).click();
  await expect(page.getByRole("heading",{name:/Hi, Aarav/})).toBeVisible();
  await page.route("**/api/food/videos/**",route=>route.fulfill({json:{status:"curated",videos:[
    {id:"YGfBRG0bOB0",title:"Related tutorial A",channel:"Fixture",origin:"Curated",thumbnail:"https://i.ytimg.com/vi/YGfBRG0bOB0/mqdefault.jpg"},
    {id:"J4D855Q9-jg",title:"Related tutorial B",channel:"Fixture",origin:"Curated",thumbnail:"https://i.ytimg.com/vi/J4D855Q9-jg/mqdefault.jpg"}
  ]}}));
  await page.goto("/recipes?q=Banana+kettle+oats");
  await page.getByRole("button",{name:"View Banana kettle oats",exact:true}).click();
  const recipe=page.getByRole("dialog");
  await recipe.getByRole("button",{name:"Cooking",exact:true}).click();
  await recipe.getByText("Cooking videos",{exact:true}).click();
  await expect(recipe.getByText(/Offline tutorials/)).toBeVisible();
  await expect(recipe.getByRole("group",{name:"More tutorials"})).toBeVisible();
  await expect(recipe.locator("iframe")).toHaveCount(0);
  await expect(recipe.getByRole("button",{name:"YouTube needs internet"})).toBeDisabled();
  await page.goto("/markets");
  await expect(page.getByText(/Offline map: live maps/)).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.locator(".leaflet-container")).toHaveCount(0);
  await page.route("**/api/food/commerce/food-web?*",route=>route.fulfill({json:{items:[
    {title:"Biryani fixture",vendor:"Swiggy",price:18000,restaurant:"Fixture restaurant",area:"Bengaluru",
      image:"https://images.openfoodfacts.org/images/products/123.jpg",url:"https://www.swiggy.com/",source:"indexed",checked_at:"2026-01-01"}
  ]}}));
  await page.goto("/compare?mode=prepared&q=biryani");
  await expect(page.getByText(/Offline: showing saved observations/)).toBeVisible();
  await expect(page.getByText("Biryani fixture",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Connect Swiggy"})).toHaveCount(0);
  await page.goto("/pantry/import?method=photo");
  await expect(page.getByText(/Grocery photo recognition requires a model download/)).toBeVisible();
  expect(external).toEqual([]);
});
