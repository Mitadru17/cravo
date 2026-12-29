import {expect,test} from "@playwright/test";

test("navigation is collapsed by default and accessible from the full-width workspace", async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/demo");
  await page.getByRole("button",{name:"Open demo"}).click();
  const trigger=page.locator("button.toolbar-menu");
  await expect(trigger).toHaveAccessibleName("Open navigation menu");
  await expect(trigger).toHaveAttribute("aria-expanded","false");
  await expect(page.getByRole("navigation",{name:"Main navigation"})).toHaveCount(0);
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Navigation menu"});
  await expect(dialog.getByRole("button",{name:"Close navigation menu"})).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded","true");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole("link",{name:"Discover"}).click();
  await expect(page.getByRole("heading",{name:"Discover",exact:true})).toBeVisible();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded","false");
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("navigation",{name:"Mobile navigation"})).toBeVisible();
  await trigger.click();
  await dialog.getByRole("link",{name:"Food budget"}).click();
  await expect(page.getByRole("heading",{name:"Food budget",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
