import { expect, test } from "@playwright/test";
import { googleEmbedUrl } from "../components/google-maps";

test("landing reflects authenticated session and signs out without opening another demo", async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("link",{name:"Sign in",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Try the demo"})).toBeVisible();
  await page.getByRole("link",{name:"Try the demo"}).click();
  await page.getByRole("button",{name:"Open demo"}).click();
  await expect(page).toHaveURL(/\/today$/);
  const first = await (await page.request.get("/api/me")).json();
  expect(first.demo).toBeTruthy();
  await page.goto("/");
  await expect(page.getByText("Aarav",{exact:true}).first()).toBeVisible();
  await expect(page.getByRole("link",{name:"Sign in",exact:true})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Try the demo"})).toHaveCount(0);
  await page.getByRole("button",{name:"Account menu"}).click();
  await expect(page.getByRole("button",{name:"Sign out",exact:true})).toBeVisible();
  await page.locator(".landing-account-menu").getByRole("link",{name:"Go to Dashboard"}).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/today$/);
  expect((await (await page.request.get("/api/me")).json()).email).toBe(first.email);
  await page.goto("/");
  await page.getByRole("button",{name:"Account menu"}).click();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page.getByRole("link",{name:"Sign in",exact:true})).toBeVisible();
  expect((await page.request.get("/api/me")).status()).toBe(401);
});

test("password controls preserve value and are never form submits", async ({page}) => {
  for (const route of ["/login","/register"]) {
    await page.goto(route);
    const password=page.getByLabel("Password",{exact:true});
    await password.fill("local-test-password");
    await expect(password).toHaveAttribute("type","password");
    const toggle=page.getByRole("button",{name:"Show password"});
    await toggle.click();
    await expect(password).toHaveAttribute("type","text");
    await expect(password).toHaveValue("local-test-password");
    await page.getByRole("button",{name:"Hide password"}).click();
    await expect(password).toHaveAttribute("type","password");
    await expect(page).toHaveURL(new RegExp(route+"$"));
  }
});

test("Google Maps adapter creates official Embed search URLs, no fake place data", () => {
  const url = new URL(googleEmbedUrl("fake-test-key","restaurants near 560098",14,{lat:12.9164,lon:77.5166}));
  expect(url.origin + url.pathname).toBe("https://www.google.com/maps/embed/v1/search");
  expect(url.searchParams.get("q")).toBe("restaurants near 560098");
  expect(url.searchParams.get("center")).toBe("12.916,77.517");
  expect(url.searchParams.get("region")).toBe("IN");
});

test("local markets honestly label map provider and preserve a free fallback", async ({page}) => {
  expect((await page.request.post("/api/auth/demo")).ok()).toBeTruthy();
  await page.route("**/api/food/location/markets?*", route => route.fulfill({json:{
    centre:{lat:12.916,lon:77.516},scope:"postal area",source:"OpenStreetMap · area search",
    coverage:"Partial mapped results; nearby places may be missing.",places:[{
      id:"node/1",name:"Example grocery",category:"Grocery shop",group:"groceries",lat:12.917,lon:77.516,
      address:"Test area",hours:"",url:"https://www.openstreetmap.org/node/1",distance:0.1
    }]
  }}));
  // Never call Google during a browser regression test, even with an authorized key configured.
  await page.route("https://www.google.com/maps/embed/v1/search?*", route => route.fulfill({contentType:"text/html",body:"<p>Map frame fixture</p>"}));
  await page.goto("/markets");
  await expect(page.getByText("Example grocery")).toBeVisible();
  if (process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY) {
    await expect(page.getByLabel("Map provider")).toHaveValue("google");
    const frame = page.getByTitle("Google Maps search results");
    await expect(frame).toHaveAttribute("src", /^https:\/\/www\.google\.com\/maps\/embed\/v1\/search\?/);
    await page.getByLabel("Map provider").selectOption("osm");
    await expect(frame).toHaveCount(0);
  } else {
    await expect(page.getByText(/Embedded Google Maps is not configured/)).toBeVisible();
    await expect(page.getByRole("link",{name:"Search Google Maps"})).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/search\/\?/);
  }
});
