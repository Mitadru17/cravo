# Cravo Phase 4

## User workflow

- **Today** accepts a typed or spoken food request. It can reuse the user’s profile, daily allowance, inventory and local preferences. A request with no known allowance asks for a meal cap. Optional controls adjust time, diet, hunger, mood and acquisition preferences.
- **Discover** searches one collection. Curated Cravo recipes, private recipes, TheMealDB recipes and Wikibooks references share the same card and detail conventions. Saved recipes and ingredient browsing live in the same screen.
- **Plan** organizes meals and a pantry-adjusted shopping list. **Food budget** and **History** show confirmed spending and meals. **Profile** controls diet, equipment and location. The detailed check-in and quote workflows remain available.
- **Ask Cravo** opens saved recipes, current recipe videos, cooking mode, nutrition and price details, budget and other account pages. Expense and reminder requests open a review form. Cooking steps remember progress per account and recipe in the current tab.
- Onboarding, custom recipes, meal planning, budget review and shopping comparison show progress through longer forms. Reminders honor quiet hours and opt-in settings. Weekly spending summaries run on Sunday when scheduled. Pantry items expiring within two days can produce an account-scoped notice.

## Architecture and data

Next.js sends same-origin API requests to FastAPI. **GET /food/catalogue** returns canonical IDs and normalized views. The client requests a bounded local page first. A separate debounced request adds eligible provider results to the same list. **GET /food/catalogue/{id}** resolves one recipe. **GET /food/catalogue/ingredients/{id}** returns composition, imagery, pantry quantity, city estimate and related recipes. First-party save, compare, plan, feedback, meal and expense routes retain their existing IDs.

Revision **0003** adds **recipe_sources** and **personal_recipes**. The source table uses a provider-qualified key, title, fetched date and normalized payload. An upsert compares observation times. An external lookup may serve cached details after an upstream failure and labels them accordingly. Private recipes and saved state are keyed to the account and cascade on account deletion. Existing Cravo and MealDB bookmark keys continue to resolve. Wikibooks stores the cookbook title and reference URL and links to the original written method.

The seed now contains 52 recipes and 41 ingredients, including regional preparations and paneer. SQL performs ordinary search and pagination. Retrieval uses recipe titles, ingredients, descriptions and tags. An external pass keeps distinct variants and suppresses high-overlap items when the normalized title and known cuisine or method agree. Cost and nutrient filters calculate over matching curated candidates.

## How decisions are made

**POST /food/decide** parses the request and validates optional preferences. Profile exclusions and equipment restrictions remain active. The meal cap uses the lower of the explicit cap and daily allocation when both exist. Curated ranking uses profile constraints, pantry quantities, recent meals and ratings. Dish-specific requests also check recorded alternatives when cooking the dish requires unavailable tools.

The acquisition engine evaluates usable inventory, ingredient quantities, pack sizes, fees, minimum orders, prep and elapsed time. Calculation uses integer paise. A pantry-covered meal can have zero checkout cost and a positive ingredient value. Missing pickup timing, fees or portion data limit what can be recommended. Prepared quotes are dated observations entered by the user and matched to dish, location and servings. Viewing estimates and comparisons leaves the ledger unchanged.

Gemini Developer API output chooses from approved explanation labels for screened recipes. The application validates the returned values. Budget calculations, allergy screening and checkout feasibility are deterministic. The companion opens validated routes and can suggest curated variants. External and private recipes carry unverified nutrition, allergy and price states where the necessary information is unavailable.

## Nutrition and media

Ingredient composition is per 100 g from USDA FoodData Central. Paneer uses FNDDS record 2705740, which reports 15.9 g protein per 100 g for that source food. Recipe nutrition derives from the portions of source foods. The city price model contains dated sample estimates. [USDA FoodData Central](https://fdc.nal.usda.gov/food-details/2705740/nutrients)

Cravo uses bundled recipe and ingredient illustrations first, then allowlisted source images. Bundled images are optimized WebP. A dish or ingredient icon handles items that lack a reliable image. Recipe detail exposes available quantities, pantry gaps, allergens, cost estimates and nutrition provenance.

YouTube search starts on request. Matching uses dish and method terms, then checks public embeddability and India availability. Language is selectable. The player loads on selection, with curated and source-linked tutorials as fallbacks. [YouTube search](https://developers.google.com/youtube/data/reference/rest/v3/search/list) · [YouTube video details](https://developers.google.com/youtube/v3/docs/videos/list)

## Integrations and costs

Verified on 24 November 2026. Credentials live in the Git-ignored server environment. Browser builds receive no keys.

| Provider | Live verification | Access, cost and fallback |
| --- | --- | --- |
| TheMealDB | Pad Thai returned a recipe and source image through Discover. | The development key supports educational lookup. Public deployment needs the appropriate authorized key. Source credits and freshness are retained. [TheMealDB terms](https://www.themealdb.com/terms_of_use.php) |
| Wikibooks Cookbook | Matar Paneer returned the cookbook reference. | Public cookbook search supplies linked references when the primary source has insufficient coverage. [Wikimedia API access policy](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy) |
| YouTube Data API | The configured key returned four checked live tutorials for Masoor dal and rice, plus the curated fallback. | Cravo caps searches at 40 per process per day and caches for 24 hours. The project quota is visible in Google’s console. [YouTube Data API quota](https://developers.google.com/youtube/data/getting-started) |
| Rewalto | Identity and balance succeeded. A guarded atta lookup at pincode 560034 returned ten priced observations, one fresh within 24 hours. The free balance went from 1,000 to 999 and the paid balance stayed at zero. | Lookup caps at ten listings and 12 lookups per process per day. Each lookup requires free credits and zero paid or held credits. Results are dated shelf observations. Public display requires appropriate reuse rights. [Rewalto API](https://rewalto.com/developers/docs) · [Rewalto pricing](https://rewalto.com/pricing?tab=shelf) |
| Gemini Developer API | Model listing, Gemma 4 token counting and synthetic free-only Gemma 4 generation succeeded. The recommendation adapter used built-in reasons in live checks because upstream calls returned 503, timed out or failed output validation. Fixture tests verify accepted and rejected values. | Google lists Gemma 4 input and output as free with no paid tier. Cravo caps generation at 20 per process per day and falls back to built-in reasons. Flash overrides require confirmation that the existing project is unbilled through GEMINI_FREE_TIER_CONFIRMED. [Google model pricing](https://ai.google.dev/gemini-api/docs/pricing#gemma-4) |

Cache reads coalesce by request key. Failed reads use a short cache before retry. Local catalogue and decision requests can proceed while an upstream lookup runs. Counters and response caches are process-local. A multi-worker deployment should share limits and respect the provider project quota.

No paid plan was activated. Prepared-meal options use recorded quotes and outbound links because direct ordering credentials and a verified live checkout API were unavailable. Browser reminders work during a signed-in session. Closed-tab push and microphone hardware are unverified. Planning, logging, checkout screening and automatic nutrition calculation require a curated recipe with sufficient data. Recipe adaptations use existing vetted alternatives.

## Verification

- 32 API tests passed on SQLite and PostgreSQL. Eight Chromium journeys passed for natural requests, inline comparison, saved recipes, provider failure, mobile, registration, budget and reminders.
- The Aarav fixture shows ₹0 pantry checkout, ₹17.93 ingredient value and the ₹42 canteen quote, with the ledger unchanged.
- The local SQLite database was backed up and upgraded from Phase 3. All original rows matched across ten user-data tables with zero foreign-key violations.
- Next.js production build, type checks and lint passed. Axe reported zero violations on the inspected Today, recipe detail and mobile Discover states at a 390 px mobile viewport. The design detector flagged the existing Fraunces headings, which remain part of the Cravo design system.
- Phase 3 checkpoint **c5847d0**.
