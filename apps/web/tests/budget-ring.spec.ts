import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("budget progress is one continuous scaled arc at zero, partial and full values", async ({page}) => {
  await page.setViewportSize({width:1366,height:768});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.request.post("/api/auth/register",{data:{email:`ring-${randomUUID()}@example.com`,password:"budget chart test password"}}).then(response=>expect(response.ok()).toBeTruthy());
  await page.request.put("/api/profile",{data:{name:"Chart verifier",city:"Bengaluru",diet:"vegetarian",goal:"balanced",minutes:10,equipment:["kettle"],exclusions:[],reminder:true}}).then(response=>expect(response.ok()).toBeTruthy());
  const {today}=await (await page.request.get("/api/budgets")).json();
  const ends=new Date(Date.parse(today+"T12:00:00Z")+6*86_400_000).toISOString().slice(0,10);
  await page.request.post("/api/budgets",{data:{starts:today,ends,allocated:100000,daily_limit:null}}).then(response=>expect(response.ok()).toBeTruthy());
  await page.goto("/today");
  const budget=page.locator(".today-budget");
  async function assertArc(mode:"used"|"remaining",percent:number) {
    const ring=budget.getByRole("progressbar",{name:`Food budget ${mode}`});
    await expect(ring).toBeVisible();
    await expect(ring).toHaveAttribute("aria-valuenow",String(percent));
    const segment=ring.locator("g circle");
    await expect(segment).toHaveCount(1);
    await expect.poll(()=>segment.evaluate(el=>{
      const css=getComputedStyle(el);
      const [dash,gap]=css.strokeDasharray.split(/[, ]+/).map(value=>Number.parseFloat(value));
      const length=(el as SVGCircleElement).getTotalLength();
      const fraction=Math.min(1,dash/length)*100;
      return Math.abs(fraction-Number(el.closest('[role="progressbar"]')?.getAttribute("aria-valuenow")))<=.7 &&
        gap>=length-.5 && css.vectorEffect==="none" && css.strokeLinecap==="butt";
    })).toBe(true);
    await expect.poll(()=>ring.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      const centerX=rect.left+rect.width/2,centerY=rect.top+rect.height/2;
      return [...el.querySelectorAll("strong,small")].every(label=>{
        const r=label.getBoundingClientRect();
        return [[r.left,r.top],[r.right,r.top],[r.left,r.bottom],[r.right,r.bottom]]
          .every(([x,y])=>Math.hypot(x-centerX,y-centerY)<=rect.width*.35+2);
      });
    })).toBe(true);
  }
  async function addExpense(amount:number) {
    await page.getByRole("button",{name:"Log expense",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"Record an expense"});
    await dialog.getByLabel("Amount (₹)").fill(String(amount));
    await dialog.getByLabel("What did you buy?").fill("Budget ring check");
    await dialog.getByRole("button",{name:"Record expense"}).click();
  }
  await assertArc("used",0);
  await budget.getByRole("button",{name:"Remaining",exact:true}).click();
  await assertArc("remaining",100);
  await budget.getByRole("button",{name:"Used",exact:true}).click();
  await addExpense(280);
  await assertArc("used",28);
  await budget.getByRole("button",{name:"Remaining",exact:true}).click();
  await assertArc("remaining",72);
  await page.setViewportSize({width:390,height:844});
  await assertArc("remaining",72);
  await budget.getByRole("button",{name:"Used",exact:true}).click();
  await assertArc("used",28);
  await addExpense(720);
  await assertArc("used",100);
  await budget.getByRole("button",{name:"Remaining",exact:true}).click();
  await assertArc("remaining",0);
});
