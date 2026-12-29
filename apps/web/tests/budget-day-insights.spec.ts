import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("budget trend date scopes category, balance, allowance and confirmed expense changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.post("/api/auth/register", { data: { email: `budget-day-${randomUUID()}@example.com`, password: "test password for cravo" } }).then(response => expect(response.ok()).toBeTruthy());
  await page.request.put("/api/profile", { data: {
    name: "Budget reviewer", city: "Bengaluru", diet: "vegetarian", goal: "balanced",
    minutes: 10, equipment: ["kettle"], exclusions: [], reminder: true
  }}).then(response => expect(response.ok()).toBeTruthy());
  const data = await (await page.request.get("/api/budgets")).json();
  const today: string = data.today;
  const shift = (value:number) => new Date(Date.parse(today + "T12:00:00Z") + value * 86_400_000).toISOString().slice(0,10);
  const first = shift(-3), second = shift(-2), empty = shift(-1);
  await page.request.post("/api/budgets", { data: { starts:shift(-4), ends:shift(4), allocated:100000, daily_limit:20000 } }).then(response=>expect(response.ok()).toBeTruthy());
  for (const [label,category,amount,day] of [
    ["Rice bag","Groceries",10000,first],["Campus lunch","Canteen",5000,first],["Takeaway","Delivery",20000,second],
  ]) {
    await page.request.post("/api/expenses", { data:{label,category,amount,day,request_key:randomUUID()} }).then(response=>expect(response.ok()).toBeTruthy());
  }
  await page.goto("/budget");
  const balance = page.getByTestId("view-budget-balance");
  const categories = page.getByRole("region", {name:"Spending by category"});
  const trend = page.getByRole("region", {name:"Spending trend"});
  const daily = page.getByRole("region", {name:"Daily spending room"});
  await expect(balance).toHaveText("₹650");
  await expect(categories.getByRole("button",{name:/Groceries/})).toBeVisible();
  await expect(categories.getByRole("button",{name:/Delivery/})).toBeVisible();

  const dateButton = (day:string) => trend.getByRole("button").filter({has:page.locator(`time[datetime="${day}"]`)});
  await dateButton(first).click();
  await expect(balance).toHaveText("₹850");
  await expect(page.getByTestId("current-period-balance")).toHaveText("₹650");
  await expect(categories.getByRole("button",{name:/Groceries/})).toContainText("₹100");
  await expect(categories.getByRole("button",{name:/Canteen/})).toContainText("₹50");
  await expect(categories.getByRole("button",{name:/Delivery/})).toHaveCount(0);
  await expect(page.getByText("Rice bag",{exact:true})).toBeVisible();
  await expect(page.getByText("Campus lunch",{exact:true})).toBeVisible();
  await expect(page.getByText("Takeaway",{exact:true})).toHaveCount(0);
  await expect(daily.getByText("₹150",{exact:true})).toBeVisible();
  await categories.getByRole("button",{name:/Groceries/}).click();
  await expect(dateButton(first)).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText("Campus lunch",{exact:true})).toHaveCount(0);
  await expect(page.getByText("Rice bag",{exact:true})).toBeVisible();

  await dateButton(second).click();
  await expect(balance).toHaveText("₹650");
  await expect(categories.getByRole("button",{name:/Delivery/})).toContainText("₹200");
  await expect(categories.getByRole("button",{name:/Groceries/})).toHaveCount(0);
  await expect(page.getByText("Takeaway",{exact:true})).toBeVisible();

  // A zero-spend date remains selectable; allowance reflects the budget through that date.
  await page.getByLabel("Spending date").fill(empty);
  await expect(dateButton(empty)).toHaveAttribute("aria-pressed","true");
  await expect(categories.getByText("No spending recorded for this date.")).toBeVisible();
  await expect(page.getByText("No expenses recorded",{exact:true})).toBeVisible();
  await expect(balance).toHaveText("₹650");
  await expect(daily.getByText("Estimated allowance left that day")).toBeVisible();

  // Confirm a real expense for the selected date, then verify all current scopes refresh.
  await page.getByRole("button",{name:"Add expense"}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Amount (₹)").fill("25");
  await dialog.getByRole("radio",{name:"Canteen"}).check();
  await dialog.getByLabel("What did you buy?").fill("Fresh expense");
  await dialog.getByRole("button",{name:"Yesterday",exact:true}).click();
  await dialog.getByRole("button",{name:"Record expense",exact:true}).click();
  await expect(balance).toHaveText("₹625");
  await expect(page.getByTestId("current-period-balance")).toHaveText("₹625");
  await expect(categories.getByRole("button",{name:/Canteen/})).toContainText("₹25");
  await expect(page.getByText("Fresh expense",{exact:true})).toBeVisible();

  await page.getByRole("button",{name:"Whole period",exact:true}).click();
  await expect(balance).toHaveText("₹625");
  await expect(page.getByTestId("current-period-balance")).toHaveCount(0);
  await expect(categories.getByRole("button",{name:/Groceries/})).toContainText("₹100");
  await expect(categories.getByRole("button",{name:/Canteen/})).toContainText("₹75");
  await expect(categories.getByRole("button",{name:/Delivery/})).toContainText("₹200");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
