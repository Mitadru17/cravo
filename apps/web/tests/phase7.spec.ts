import { expect, test } from "@playwright/test";

test("catalogue pages preserve search state and filters in the address", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Discover" }).click();
  const navigation = page.getByRole("navigation", { name: "Catalogue pages" });
  const cards = page.locator(".catalog-card-main");
  await expect(cards).toHaveCount(12);
  const first = await cards.evaluateAll(items => items.map(item => item.getAttribute("aria-label")));
  await navigation.getByRole("link", { name: "Page 2" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Page 2 of" })).toBeVisible();
  const second = await cards.evaluateAll(items => items.map(item => item.getAttribute("aria-label")));
  await navigation.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/page=3/);
  await expect(page.getByRole("status").filter({ hasText: "Page 3 of" })).toBeVisible();
  const third = await cards.evaluateAll(items => items.map(item => item.getAttribute("aria-label")));
  expect(new Set([...first, ...second, ...third]).size).toBe(36);
  await navigation.getByRole("link", { name: "Previous page" }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.goBack();
  await expect(page).toHaveURL(/page=3/);
  await page.getByText("Filters", { exact: true }).click();
  await page.getByRole("combobox", { name: "Cuisine" }).selectOption("Bengali");
  await expect(page).toHaveURL(/cuisine=Bengali$/);
  await page.getByRole("button", { name: "Search recipes" }).click();
  await page.getByRole("dialog", { name: "Search recipes" }).getByRole("searchbox").fill("Shukto");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("button", { name: "View Shukto" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Search recipes" })).toHaveText("Shukto");
  await expect(page.getByRole("button", { name: "View Shukto" })).toBeVisible();
});

test("Dadi selects an available voice and mute cancels without opening chat or a microphone", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const synthesis = window.speechSynthesis;
    const record = { spoken: [] as { text: string; lang: string; voiceURI: string }[], cancel: 0, microphones: 0 };
    Reflect.set(window, "dadiSpeechTest", record);
    const start = () => { record.microphones++; };
    Object.defineProperty(window, "SpeechRecognition", { value: class { start = start; } });
    Object.defineProperties(synthesis, {
      getVoices: { value: () => [{ name: "Test Indian English", voiceURI: "test-indian-english", lang: "en-IN", localService: true }] },
      cancel: { value: () => { record.cancel++; } },
      speak: { value: (utterance: SpeechSynthesisUtterance) => {
        record.spoken.push({ text: utterance.text, lang: utterance.lang, voiceURI: utterance.voice?.voiceURI ?? "" });
        utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
      } },
    });
    Object.defineProperty(SpeechSynthesisUtterance.prototype, "voice", { writable: true, configurable: true, value: null });
  });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open demo" }).click();
  await page.getByRole("link", { name: "Profile settings" }).click();
  await page.getByRole("button", { name: "Privacy & Dadi" }).click();
  await page.getByRole("combobox", { name: "Speech voice" }).selectOption("test-indian-english");
  await page.getByRole("button", { name: "Unmute Dadi" }).click();
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Today" }).click();
  await page.getByRole("textbox", { name: "What are you craving today?" }).fill("Banana kettle oats under ₹100");
  await page.getByRole("button", { name: "Find meals" }).click();
  await expect(page.getByRole("heading", {name:"Meals for this request"})).toBeVisible();
  const silent = await page.evaluate(() => Reflect.get(window, "dadiSpeechTest"));
  expect(silent.spoken).toEqual([]);
  await page.getByRole("button",{name:"Ask Dadi"}).click();
  const chat=page.getByRole("dialog",{name:"Ask Dadi"});
  await chat.getByRole("button",{name:"Compare paneer prices"}).click();
  await expect(chat.getByRole("link",{name:"Compare grocery prices"})).toBeVisible();
  expect((await page.evaluate(()=>Reflect.get(window,"dadiSpeechTest"))).spoken).toEqual([]);
  await chat.getByRole("button",{name:"Read reply"}).click();
  await expect(page.locator(".dadi-dock [data-dadi-state=speaking]")).toBeVisible();
  const before = await page.evaluate(() => Reflect.get(window, "dadiSpeechTest"));
  expect(before.spoken).toEqual([expect.objectContaining({ lang: "en-IN", voiceURI: "test-indian-english" })]);
  await page.getByRole("button", { name: "Mute Dadi" }).click();
  await expect(page.locator(".dadi-dock [data-dadi-state=speaking]")).toHaveCount(0);
  await page.getByRole("button", { name: "Unmute Dadi" }).click();
  await chat.getByRole("button",{name:"Close dialog"}).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await page.evaluate(() => Reflect.get(window, "dadiSpeechTest"));
  expect(after.cancel).toBeGreaterThan(before.cancel);
  expect(after.spoken).toEqual(before.spoken);
  expect(after.microphones).toBe(0);
});

test("dish comparison keeps app prices visible and opens an illustrated search", async ({ page }) => {
  expect((await page.request.post("/api/auth/demo")).ok()).toBeTruthy();
  await page.route("**/api/food/commerce/food-web?*", route => route.fulfill({json:{items:[
    {title:"Chicken dum biryani",vendor:"Swiggy",price:17000,restaurant:"Shetty's Kitchen",area:"Sanjay Nagar",
      url:"https://www.swiggy.com/",source:"indexed",checked_at:""},
    {title:"Chicken biryani",vendor:"Zomato",price:19000,restaurant:"Kerala Brothers Restaurant",area:"Sanjay Nagar",
      url:"https://www.zomato.com/",source:"indexed",checked_at:""},
    {title:"Chicken biryani",vendor:"Swiggy",price:23000,restaurant:"Papanna's Biryani",area:"Sanjay Nagar",
      url:"https://www.swiggy.com/",source:"indexed",checked_at:""},
  ]}}));
  await page.goto("/compare?mode=prepared&q=chicken+biriyani&cap=200");
  const swiggy = page.getByRole("region",{name:"Swiggy prices",exact:true});
  const zomato = page.getByRole("region",{name:"Zomato prices",exact:true});
  await expect(swiggy.getByRole("article").first()).toContainText("₹170");
  await expect(zomato.getByRole("article")).toContainText("₹190");
  await swiggy.getByText("1 price above ₹200").click();
  await expect(swiggy.getByText("₹230")).toBeVisible();
  await page.getByRole("button",{name:"Zomato",exact:true}).click();
  await expect(swiggy).toHaveCount(0);
  await page.getByRole("button",{name:"Search dishes or restaurants"}).click();
  const picker = page.getByRole("dialog",{name:"Search dishes or restaurants"});
  await expect(picker.getByRole("searchbox")).toBeFocused();
  const image = picker.getByRole("button",{name:/^Chicken biryani/i}).first().locator("img");
  await expect.poll(() => image.evaluate((element:HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(zomato).toBeVisible();
});
