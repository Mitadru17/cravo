import { expect, test, type Locator } from "@playwright/test";

async function expectLocalPicture(picture: Locator) {
  await picture.scrollIntoViewIfNeeded();
  await expect.poll(() => picture.evaluate(node => {
    const img = node as HTMLImageElement;
    const url = new URL(img.getAttribute("src") ?? "", window.location.origin);
    return url.origin === window.location.origin && /^\/(food|ingredients|characters)\//.test(url.pathname);
  })).toBe(true);
  await expect.poll(() => picture.evaluate(node => {
    const img = node as HTMLImageElement;
    return img.complete && img.naturalWidth > 0;
  })).toBe(true);
}

test("pre-sized static photos avoid optimizer routing on landing and signed-in screens", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const optimizedRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/_next/image") optimizedRequests.push(request.url());
  });
  await page.goto("/");
  const heroPhotos=page.locator(".landing-photo img");
  await expect(heroPhotos).toHaveCount(2);
  await expectLocalPicture(heroPhotos.nth(0));
  await expectLocalPicture(heroPhotos.nth(1));
  await page.goto("/login");
  await expectLocalPicture(page.locator(".access-art img"));

  expect((await page.request.post("/api/auth/demo")).ok()).toBe(true);
  await page.goto("/today");
  await expectLocalPicture(page.locator(".intent-photo img"));
  await expectLocalPicture(page.locator(".dadi-dock img").first());
  await page.goto("/recipes");
  await expectLocalPicture(page.locator(".food-visual img").first());
  expect(optimizedRequests).toEqual([]);

  const manifest = await page.request.get("/characters/dadi/character-manifest.json");
  expect(manifest.ok()).toBe(true);
  expect((await manifest.json()).model).toBe("dadi.glb");
  const model = await page.request.head("/characters/dadi/dadi.glb");
  expect(model.ok()).toBe(true);
  expect(model.headers()["content-type"]).not.toContain("text/html");
});
