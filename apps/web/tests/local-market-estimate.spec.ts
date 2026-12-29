import { expect, test } from "@playwright/test";

test("missing-ingredient link preloads an honest quantity estimate and suggests grocery areas", async ({ page }) => {
  expect((await page.request.post("/api/auth/demo")).ok()).toBeTruthy();
  await page.route("**/api/food/location/prices?*", route => route.fulfill({json: {
    items:[], status:"", shop_types:["Produce shop","Grocery shop","Supermarket"],
    estimate:{ingredient:"Apple", ingredient_id:"apple", city:"Bengaluru", date:"2026-12-29", paise_per_kg:20000, source:"Dated city benchmark", modelled:false}
  }}));
  await page.route("**/api/food/location/markets?*", route => route.fulfill({json: {
    scope:"postal area", source:"Test mapped places", centre:{lat:12.9,lon:77.5}, places:[
      {id:"1", name:"Nearby cafe", category:"Café", group:"eateries", address:"",hours:"",url:"https://www.openstreetmap.org/node/1",distance:.1,lat:12.9,lon:77.5},
      {id:"2", name:"Produce market", category:"Produce shop", group:"groceries", address:"",hours:"",url:"https://www.openstreetmap.org/node/2",distance:.4,lat:12.9,lon:77.5}
    ]
  }}));
  await page.goto("/markets?q=Apple&required_g=250");
  const estimate = page.getByRole("region",{name:"Local market price estimate"});
  await expect(estimate.getByRole("heading",{name:"Apple",exact:true})).toBeVisible();
  await expect(estimate.getByLabel("Quantity (g)")).toHaveValue("250");
  await expect(estimate.getByText("Estimated for 250 g")).toBeVisible();
  await expect(estimate.getByText("₹50",{exact:true})).toBeVisible();
  await estimate.getByLabel("Quantity (g)").fill("500");
  await expect(estimate.getByText("₹100",{exact:true})).toBeVisible();
  await expect(estimate.getByText(/not an individual shop quotation/)).toBeVisible();
  await expect(page.getByText("Produce market",{exact:true})).toBeVisible();
  await expect(page.getByText(/Likely shop type · stock unverified/)).toBeVisible();
  await expect(page.getByText("Nearby cafe",{exact:true})).toHaveCount(0);
});
