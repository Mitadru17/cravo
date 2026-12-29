import {expect,test} from "@playwright/test";

test("Today prioritizes core data, batches reads, reuses fresh data, and refreshes after confirmed spending",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const requests:string[]=[];
  page.on("request",request=>{
    const url=new URL(request.url());
    if(request.method()==="GET" && url.pathname.startsWith("/api/")) requests.push(url.pathname);
  });
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await expect(page.getByRole("heading",{name:"Hi, Aarav."})).toBeVisible();
  const ring=page.getByRole("progressbar",{name:"Food budget used"});
  await expect(ring).toBeVisible();
  await expect(page.locator(".featured-grid")).toBeVisible();
  expect(requests.filter(path=>path==="/api/dashboard")).toHaveLength(1);
  expect(requests.filter(path=>path==="/api/food/catalogue/featured")).toHaveLength(1);
  expect(requests.filter(path=>["/api/budgets","/api/expenses","/api/history"].includes(path))).toHaveLength(0);
  const mobile=page.getByRole("navigation",{name:"Mobile navigation"});
  await mobile.getByRole("link",{name:"Discover"}).click();
  await expect(page.getByRole("heading",{name:"Discover",exact:true})).toBeVisible();
  await mobile.getByRole("link",{name:"Today"}).click();
  await expect(ring).toBeVisible();
  expect(requests.filter(path=>path==="/api/dashboard")).toHaveLength(1);
  expect(requests.filter(path=>path==="/api/food/catalogue/featured")).toHaveLength(1);
  const before=Number(await ring.getAttribute("aria-valuenow"));
  await page.getByRole("button",{name:"Log expense"}).click();
  const expense=page.getByRole("dialog",{name:"Record an expense"});
  await expense.getByLabel("Amount (₹)").fill("100");
  await expense.getByLabel("What did you buy?").fill("Cache invalidation");
  await expense.getByRole("button",{name:"Record expense"}).click();
  await expect.poll(async()=>Number(await ring.getAttribute("aria-valuenow"))).toBeGreaterThan(before);
  expect(requests.filter(path=>path==="/api/dashboard")).toHaveLength(2);
  expect(requests.filter(path=>path==="/api/food/catalogue/featured")).toHaveLength(1);
  // Mobile companion is lightweight until the visitor opens its chat.
  expect(await page.locator(".dadi-model").count()).toBe(0);
});
