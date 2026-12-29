import { expect, test } from "@playwright/test";

test("Dadi chat keeps the draft, saves real history and confirms clearing it", async ({page}) => {
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.setViewportSize({width:390,height:844});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const portrait = await page.locator(".dadi-dock .dadi-visual").elementHandle();
  await page.getByRole("button",{name:"Ask Dadi"}).click();
  let chat=page.getByRole("dialog",{name:"Ask Dadi"});
  await expect(chat.getByText("What can I help with?")).toBeVisible();
  await expect(chat.locator(".dadi-visual")).toHaveCount(1);
  expect(await portrait?.evaluate(node=>node.isConnected)).toBe(true);
  const shortcut=chat.getByRole("button",{name:"How many calories today?"});
  await expect(shortcut).toBeVisible();
  await expect(shortcut).toHaveCSS("color","rgb(25, 71, 51)");
  await expect(shortcut).toHaveCSS("background-color","rgb(242, 247, 242)");
  const panel=await chat.boundingBox();
  expect(panel!.x+panel!.width).toBeLessThanOrEqual(390);
  expect(panel!.y+panel!.height).toBeLessThanOrEqual(844);
  await chat.getByRole("textbox",{name:"Message Dadi"}).fill("What is in my pantry?");
  await chat.getByRole("button",{name:"Close dialog"}).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Ask Dadi"})).toBeFocused();
  await page.getByRole("button",{name:"Ask Dadi"}).click();
  chat=page.getByRole("dialog",{name:"Ask Dadi"});
  await expect(chat.getByRole("textbox",{name:"Message Dadi"})).toHaveValue("What is in my pantry?");
  await chat.getByRole("button",{name:"Send message"}).click();
  await expect(chat.getByText(/Your usable stock includes/)).toBeVisible();
  await chat.getByRole("button",{name:"Close dialog"}).click();
  await page.reload();
  await page.getByRole("button",{name:"Ask Dadi"}).click();
  chat=page.getByRole("dialog",{name:"Ask Dadi"});
  await expect(chat.getByText(/Your usable stock includes/)).toBeVisible();
  await chat.getByRole("button",{name:"Clear chat"}).click();
  await expect(chat.getByRole("group",{name:"Clear chat confirmation"})).toBeVisible();
  await chat.getByRole("button",{name:"Cancel"}).click();
  await expect(chat.getByText(/Your usable stock includes/)).toBeVisible();
  await chat.getByRole("button",{name:"Clear chat"}).click();
  await chat.getByRole("button",{name:"Clear history"}).click();
  await expect(chat.getByText("What can I help with?")).toBeVisible();
  await chat.getByRole("button",{name:"How many calories today?"}).click();
  await expect(chat.getByText(/Your logged meals contain about [\d.]+ kcal/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});

test("Compare paneer quick action shows a real assistant result and opens grocery comparison",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await page.getByRole("button",{name:"Ask Dadi"}).click();
  const chat=page.getByRole("dialog",{name:"Ask Dadi"});
  await expect(chat.locator(".dadi-visual")).toHaveCSS("width","126px");
  const response=page.waitForResponse(r=>r.url().endsWith("/api/assistant")&&r.request().method()==="POST");
  await chat.getByRole("button",{name:"Compare paneer prices"}).click();
  expect((await response).ok()).toBeTruthy();
  const compare=chat.getByRole("link",{name:"Compare grocery prices"});
  await expect(compare).toBeVisible();
  await expect(compare).toHaveAttribute("href",/\/compare\?q=paneer/i);
  await compare.click();
  await expect(page).toHaveURL(/\/compare\?q=paneer/i);
  await expect(chat).toHaveCount(0);
});

test("Dadi preserves a failed quick question and lets the user retry",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  await page.getByRole("button",{name:"Ask Dadi"}).click();
  const chat=page.getByRole("dialog",{name:"Ask Dadi"});
  await page.route("**/api/assistant",async route=>{
    await route.abort("failed");
  },{times:1});
  await chat.getByRole("button",{name:"Compare paneer prices"}).click();
  await expect(chat.getByRole("alert")).toBeVisible();
  await expect(chat.getByRole("textbox",{name:"Message Dadi"})).toHaveValue("Compare paneer prices");
  await chat.getByRole("button",{name:"Retry question"}).click();
  await expect(chat.getByRole("link",{name:"Compare grocery prices"})).toBeVisible();
});
