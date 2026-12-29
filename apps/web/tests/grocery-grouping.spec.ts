import {expect,test} from "@playwright/test";

test("multiple matching pack sizes share a single retailer card without hiding pack prices or basket actions",async({page})=>{
  expect((await page.request.post("/api/auth/demo")).ok()).toBeTruthy();
  const location=await (await page.request.get("/api/food/location")).json() as {pincode:string};
  const pin=location.pincode;
  await page.route("**/api/food/commerce/grocery-web?*",route=>route.fulfill({json:{items:[
    {id:"blinkit-500",vendor:"Blinkit",title:"Tomatoes",pack:"500 g",pack_quantity:500,pack_unit:"g",price:5000,source:"indexed",checked_at:"2026-12-01",near_pin:pin,image:null,url:"https://blinkit.com/"},
    {id:"blinkit-1000",vendor:"blinkit",title:"Tomatoes",pack:"1 kg",pack_quantity:1000,pack_unit:"g",price:6500,source:"historical",checked_at:"2026-10-01",near_pin:pin,image:null,url:"https://blinkit.com/"},
    {id:"zepto-500",vendor:"Zepto",title:"Tomatoes",pack:"500 g",pack_quantity:500,pack_unit:"g",price:5500,source:"indexed",checked_at:"2026-12-01",near_pin:pin,image:null,url:"https://www.zepto.com/"},
  ]}}));
  await page.route("**/api/food/commerce/groceries?*",route=>route.fulfill({json:{state:"partial",message:"Test observations",items:[
    {id:"blinkit-250",title:"Tomatoes",vendor:"Blinkit",pack:"250 g",pack_quantity:250,pack_unit:"g",price:2800,available:true,fresh:true,source:"Test observation",observed_at:"2026-12-01",url:"https://blinkit.com/",image:null,pincode:pin},
  ]}}));
  await page.goto("/compare?q=tomato&required_g=250");
  const groups=page.locator(".retailer-pack-group");
  await expect(groups).toHaveCount(2);
  const blinkit=groups.filter({has:page.getByRole("heading",{name:"Blinkit",exact:true})});
  await expect(blinkit.locator(".retailer-pack-variant")).toHaveCount(3);
  for(const price of ["₹28","₹50","₹65"])await expect(blinkit.getByText(price,{exact:true})).toBeVisible();
  for(const pack of ["250 g","500 g","1 kg"])await expect(blinkit.getByText(pack,{exact:true})).toBeVisible();
  await expect(blinkit.getByText(/Historical reference.*Not a live price/)).toBeVisible();
  await blinkit.getByRole("button",{name:/Add Tomatoes 250 g from Blinkit to basket/}).click();
  await expect(page.getByRole("heading",{name:"Compare your basket"})).toBeVisible();
  await page.getByRole("combobox",{name:"Retailer",exact:true}).selectOption("blinkit");
  await expect(groups).toHaveCount(1);
  await expect(blinkit.locator(".retailer-pack-variant")).toHaveCount(3);
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
