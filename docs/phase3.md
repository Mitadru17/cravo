# Cravo Phase 3 handoff

Phase 3 extends the existing application. Local Git checkpoint `630aeee` preserves the starting code. Migration `0002` adds pantry, private price observations, location and reminder preferences, saved recipes, weekly plans, notification history and companion exchanges. It uses additive tables and leaves established account, budget and history contracts in place. The local SQLite database was backed up before upgrade.

## Try it

1. Run `./scripts/dev.sh` and open [Cravo](http://127.0.0.1:3000). Choose Aarav in **Try the demo** for a pantry and a clearly named demo canteen quote.
2. Open **Compare** and choose **Banana kettle oats**. Compare the pantry's ₹0 checkout with the replacement cost per serving and the demo canteen's separate checkout. The comparison is read-only.
3. Remove some oats in **Kitchen → Pantry**. To illustrate packs, use **Add quote** and enter a price and mass from a real listing, with its fees and time if known. Compare again to see missing grams, whole packs, checkout, and leftovers separately.
4. Try **Ask Cravo** from the floating bowl. Ask what you can eat for ₹80, compare part of your catalog, or say “show my budget”. “Record expense ₹70” opens a draft with a confirmation button. Follow the result into recipe details to log a meal, optionally confirm actual spending and explicitly consume pantry stock.
5. Under **Explore → External discovery**, search for **Dal fry**. Open the TheMealDB result and select its source-linked video. For the local catalog, try **Masoor dal and rice** for an attributed related stovetop tutorial. It is a dal variation, so follow the local recipe's method and equipment requirements.
6. Try the ingredient checklist, portion controls and cooking mode. Save a recipe or put it in the weekly plan. Under **Reminders**, set a local time, change quiet hours and open notification history.

## Comparison and privacy boundaries

The comparison engine takes the minimum of the user cap and the available ledger allowance. It checks safety, declared diet, equipment, total time, portion size and availability before ranking. An unknown delivery fee, stale observation or unavailable pack cannot produce a feasible checkout. Prepared quotes cannot clear ingredient exclusions without verified ingredient information. They remain visible with the reason. The economic cost of ingredients used includes an indicative replacement price for pantry stock. Checkout only charges missing ingredients, whole packs and any known checkout fees.

The optimizer evaluates listed single vendors and up to twelve vendors pairwise. It uses the cheapest available quoted pack configuration for each ingredient within a chosen basket, including repeat packs, and excludes incomplete baskets and minimum-order failures from ranking. An unverified loose-quantity price remains a city estimate. Recent private observations from at least two nearby shops can form a local range, with the shop count and date disclosed. The app does not publish individual observations or pool them across accounts. Nearby place links send the user-entered area, city or pincode to Maps after the user opens a link. Cravo itself does not need GPS.

Source freshness limits are four hours for delivery quotes, 24 hours for online grocery or nearby prepared quotes, and 14 days for local shop quotes. City estimates follow the Phase 2 180-day interval. Inactive or stale listings may remain in history. Existing expenditure stays the source for actual spending. Checkout differences are labelled projected. The app currently does not reconcile purchases to observed alternatives to produce realized savings.

## Providers and access

| Provider | Current access and use in Cravo |
| --- | --- |
| TheMealDB | Live educational recipe search and lookup by name, ingredient or cuisine. The public key `1` is used only outside production. A production deployment needs a suitable `MEALDB_API_KEY` and terms for its distribution. Responses are attributed and cached for six hours for searches and 24 hours for lookup. Unverified recipes remain discovery results outside automatic nutrition and checkout calculations. [API and educational access](https://www.themealdb.com/api.php) |
| YouTube | Source-linked video IDs and public embed support work independently of credentials. Live search needs a project `YOUTUBE_API_KEY` with YouTube Data API enabled. Search requests use the official embeddable/syndicated filters, local dish relevance checks, and a 24-hour cache. Review the project's search quota in Google Cloud. [Search API](https://developers.google.com/youtube/data/reference/rest/v3/search/list) · [Quota changes](https://developers.google.com/youtube/data/revision_history) |
| Rewalto | The public dated samples and API contract were reached. Authenticated pincode search is implemented with isolated provider errors and a 15-minute cache. It requires an account read key `REWALTO_API_KEY` and usage rights covering Cravo's display. The provider advertises 1,000 monthly free credits and one credit per ten listing results. Cravo explicitly requests at most ten listings per search. These are shelf observations with Pincode and timestamps. A dated shelf price is separate from basket checkout and fees. [API](https://rewalto.com/developers/api) · [Search contract](https://rewalto.com/developers/docs/data) |
| Swiggy Food and Instamart | Public brand links and private user quotes are available. Swiggy's production access process and limits on aggregation and competitor benchmarking need review with Swiggy for this use case before connecting. [Builders Club access](https://mcp.swiggy.com/builders/access/) |
| Zomato | Public brand link and private user quotes. The manifest documents an authorized client connection. End-user authorization and permission for the intended use are required for a live integration. [Official manifest](https://github.com/Zomato/mcp-server-manifest) |
| DataBlue and PriceGrid | Reviewed as alternatives for shelf prices and availability. No issued keys or confirmed display agreement. DataBlue advertises 1,000 one-time credits and optional paid plans. PriceGrid's published pricing page did not expose verifiable limits in this review. [DataBlue scope](https://www.datablue.dev/quick-commerce) · [DataBlue pricing](https://www.datablue.dev/pricing) · [PriceGrid](https://pricegridapi.com/) |

For paid plans, confirm current rates and redistribution rights with the provider before deployment. Development keys remain server-side in the project `.env`. Local routes and basic meal recommendations work without vendor keys.

## Companion, adaptation and reminders

The companion exposes validated navigation and review actions. Expense drafts and reminder forms require user submission. Existing authorization and ledger locks apply to the resulting writes. FastAPI stores at most 20 recent exchanges per account and offers a clear-history action. The local parser handles supported phrases. With `GEMINI_API_KEY` configured, the `GEMINI_MODEL` adapter can select from allowed read-only tools or approved recommendation reasons. Model output is validated and cannot authorize a write. Gemini receives the applicable public choices and, for eligible intent classification, the current short request. The ledger, profile and conversation history are kept out of the model payload. [Gemini pricing and data terms](https://ai.google.dev/gemini-api/docs/pricing) · [Structured output](https://ai.google.dev/gemini-api/docs/structured-output).

Chrome-family speech recognition may use a browser-provided network service. Transcripts are shown before they can be sent. Browser speech synthesis is explicitly started by a button. Typed input remains available. Catalog adaptations such as vegetable fried rice are curated and rechecked against diet, equipment and checkout context. The assistant does not generate unverified recipes or rewrite external cooking instructions. Poultry recipes require a stovetop and food thermometer. [USDA poultry cooking temperatures](https://ask.fsis.usda.gov/article/What-is-a-safe-internal-temperature-for-cooking-meat-and-poultry).

Daily reminders use the selected IANA time zone, quiet hours, deduplication, snoozing and account-scoped notification history. A signed-in tab refreshes notices periodically and can show browser alerts after permission is granted. Closed-browser push needs a future delivery service and subscription management. The preference controls keep working without browser permission.

## Remaining external work

Live Swiggy and Zomato offers, automatic cross-retailer checkout fees, community moderation and city-wide kirana coverage depend on approved commercial or public data access. The app supports private observed quotes, external map links and explicit unavailable states today. TheMealDB entries need ingredient, equipment and nutritional review before they can join the decision catalog. True live Gemini, YouTube API search and authenticated Rewalto tests require project credentials. No public deployment was requested or used.

## Verification on 24 November 2026

- 24 pytest cases passed on SQLite and 24 on PostgreSQL 18.7. Five Chromium Playwright workflows passed. Ruff, ESLint, TypeScript, Alembic schema check and the Next.js production build passed.
- The SQLite backup comparison found every original account, budget, expense, meal-log and recipe row present after migration. The catalog now has 44 recipes and 40 ingredient records.
- A real TheMealDB search and detail view rendered Dal fry in Cravo. YouTube oEmbed returned the source title and channel and the privacy-enhanced embed URL returned HTTP 200. The verification browser did not confirm playback. The original YouTube link remains available.
- The audited desktop and mobile screens had no horizontal overflow at the sampled widths between 320 and 1,440 px. After updating the companion's accessible name, the sampled axe WCAG A/AA rules reported zero violations. The Impeccable detector flagged the existing Fraunces font choice, which was retained for visual continuity.
- Mobile Lighthouse measured 91 performance, 100 accessibility and 100 best practices on the production landing page. Simulated LCP was 3.5 seconds. This is a local lab run, with no field performance claim.
- For 20 sequential SQLite loopback calls per route with the demo account, comparison was 52.0 ms median and 57.1 ms p95. Check-in was 72.9 ms median and 95.0 ms p95. These measurements exclude network providers and the browser.
- Browser tests exercised an unavailable microphone and confirmed typed fallback. Hardware recognition and synthesis depend on the browser and were not verified in the headless session.
