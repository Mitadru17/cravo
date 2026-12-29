import { expect, test } from "@playwright/test";

test("dictation resumes after a pause, preserves revised transcript and stops explicitly", async ({page}) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      static instances: FakeRecognition[] = [];
      continuous = false; interimResults = false;
      onresult?: (event:unknown)=>void; onerror?: (event:unknown)=>void; onend?:()=>void;
      stopped=false;
      start() { FakeRecognition.instances.push(this); }
      stop() { this.stopped=true; this.onend?.(); }
      results(...transcripts:string[]) { this.onresult?.({results:transcripts.map(transcript=>[{transcript}])}); }
      end() { this.onend?.(); }
    }
    Object.defineProperty(window,"SpeechRecognition",{value:FakeRecognition,configurable:true});
    Object.assign(window,{fakeDictation:FakeRecognition});
  });
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await page.getByRole("button",{name:"Use microphone"}).click();
  const field=page.getByRole("textbox",{name:"What are you craving today?"});
  await expect(page.getByRole("button",{name:"Stop listening"})).toHaveAttribute("aria-pressed","true");
  await page.evaluate(()=>{
    const input=(window as unknown as {fakeDictation:{instances:{continuous:boolean;interimResults:boolean;results:(...text:string[])=>void;end:()=>void}[]}}).fakeDictation.instances[0];
    if (!input.continuous || !input.interimResults) throw new Error("Expected continuous interim recognition");
    input.results("I want");
    input.results("I want a dosa");
    input.end();
  });
  await expect(field).toHaveValue("I want a dosa");
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {fakeDictation:{instances:unknown[]}}).fakeDictation.instances.length)).toBe(2);
  await page.evaluate(()=>{
    const input=(window as unknown as {fakeDictation:{instances:{results:(...text:string[])=>void}[]}}).fakeDictation.instances[1];
    input.results("for less");
    input.results("for less than 100 rupees");
  });
  await expect(field).toHaveValue("I want a dosa for less than 100 rupees");
  await page.getByRole("button",{name:"Stop listening"}).click();
  await expect(page.getByRole("button",{name:"Use microphone"})).toHaveAttribute("aria-pressed","false");
  await expect(page.locator(".intent-voice")).toContainText("Review the transcript");
  await page.waitForTimeout(450);
  expect(await page.evaluate(()=>(window as unknown as {fakeDictation:{instances:unknown[]}}).fakeDictation.instances.length)).toBe(2);
  await expect(page.getByRole("heading",{name:"Meals for this request"})).toHaveCount(0);
});

test("preference chips use native radios and submit the existing request values", async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await page.getByText("Adjust preferences",{exact:true}).click();
  await expect(page.getByRole("radio",{name:"My preference"})).toBeChecked();
  await page.getByText("Low cost",{exact:true}).click();
  await expect(page.getByRole("radio",{name:"Low cost"})).toBeChecked();
  await page.getByRole("group",{name:"How to get it"}).getByText("Cook",{exact:true}).click();
  await page.getByRole("group",{name:"Diet"}).getByText("Vegetarian",{exact:true}).click();
  await page.getByRole("textbox",{name:"What are you craving today?"}).fill("Banana kettle oats");
  const requestPromise=page.waitForRequest(request=>request.url().endsWith("/api/food/decide")&&request.method()==="POST");
  await page.getByRole("button",{name:"Find meals"}).click();
  const request=(await requestPromise).postDataJSON();
  expect(request).toMatchObject({mode:"cook",preference:"low-cost",diet:"vegetarian"});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});
