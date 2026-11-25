# Cravo architecture and data

The [Phase 4 implementation notes](phase4.md) describe unified discovery, request orchestration and provider safeguards.

The Phase 2 synopsis and slides describe an intended system and evaluation plan. The workspace contained both originals and the deck-authoring helper. A separate Phase 1 deck, college template and application repository were absent. The Phase 2 materials supplied the feasibility rules, categories, ledger arithmetic and evaluation cases. The application uses local Argon2id credentials because the workspace had no project-specific hosted identity configuration.

## Application boundaries

```mermaid
flowchart LR
  Web["Next.js browser interface"] --> Proxy["Same-origin /api route"]
  Proxy --> API["FastAPI"]
  API --> DB[("PostgreSQL or local SQLite")]
  API --> Engine["Deterministic recommendation engine"]
  Engine --> DB
  Engine -. "Approved meal IDs and reasons" .-> Gemini["Optional Gemini"]
```

Next.js App Router handles navigation and UI. The browser uses HTTP-only, same-site cookies. FastAPI hashes session tokens before storing them, resolves the account owner server-side, checks mutation origins and validates API inputs with Pydantic. Production mode requires an HTTPS browser origin and PostgreSQL. API rate limiting is per process. Public multi-instance hosting would require a shared limiter and deployment-level load, security and email-ownership checks.

| API area | Routes |
| --- | --- |
| Authentication and account | `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/demo`, `GET /me`, `DELETE /me` |
| Profile and catalog | `PUT /profile`, `GET /recipes`, `PUT /recipes/{id}/feedback` |
| Decision support | `POST /checkins`, `POST /assistant` |
| Ledger and history | `GET/POST /budgets`, `GET/POST /expenses`, `PUT/DELETE /expenses/{id}`, `POST /logs`, `GET /history` |

## Data model

- `users`, `sessions`, `profiles`, `restrictions` and `user_equipment` store identity and settings. Account deletion cascades to account-owned data.
- `recipes`, `ingredients`, `recipe_ingredients`, `recipe_equipment` and `equipment` describe portions, ingredient mass, USDA nutrient inputs, equipment and instructions.
- `ingredient_prices` keys quotes by ingredient, city and as-of date. Each row records INR paise per kilogram and source.
- `budgets` contain dated allocations and optional daily caps. `expenses` reference a budget and optionally a meal log. Dates for a given user's budgets cannot overlap through the API.
- `meal_logs` preserve nutrition and servings at the time of logging. `checkins` store submitted context and returned recipe IDs. `feedback` stores the current rating by user and recipe.

Alembic owns the schema. A transaction serializes ledger writes per account, and retries repeat the original create result via idempotency keys. A meal log with a confirmed expense writes both rows atomically.

## Recommendation and money calculations

1. Read the profile, today's remaining allowance, the check-in, ratings and recent logs. A check-in can narrow a profile's tools and diet.
2. Retrieve recipes and applicable city prices. Exclude incompatible diet, allergens, undeclared cooking tools, excessive prep time, unavailable cooked rice and stale or missing price inputs. Unrecognized exclusions block matches until clarified. Packaged bread and flatbread are treated as uncertain where exclusions apply. Real-world cross-contact still requires checking.
3. Scale each USDA ingredient value from 100 g to the recipe's edible ingredient amounts, then divide by serving yield. For each price line, multiply paise per kilogram by edible grams, divide by 1,000 and the serving yield, and round up to a paise. Sum the lines for a serving estimate.
4. Normalize affordability, nutrition fit, convenience, rating and current context to 0–1. Select cheapest first, then the highest weighted score for Balanced and Quick, excluding picks already returned. Cost then recipe ID resolve ties. This is a weighted heuristic. The context signal includes hunger, mood, pantry overlap and variety. Only substitutions that pass the same filter can appear.
5. Recheck feasibility. If Gemini is enabled, it can select one approved reason tag per approved meal ID. It receives only public recipe IDs and approved reason choices. JSON shape and enum values are validated against the same list. Errors, timeout or a missing key select local templates. The local assistant parses supported phrases into the same validated recommendation context.

The ledger derives remaining balance from allocation minus confirmed expense rows. Flexible daily allowance uses whole paise and days remaining inclusive of today. For available spending today, Cravo divides the opening balance across those days, subtracts today's recorded expenses and also applies any personal daily cap. Spending room is clamped to zero. Negative balances remain visible. A meal cap may further narrow today's allowance. A projected balance subtracts the estimated meal cost from the current ledger balance without creating an expense.

## Sources and maintenance

The starter catalog has 40 authored recipes and 39 ingredients. USDA FoodData Central SR Legacy April 2018 supplies generic nutrient composition values under CC0. Each ingredient stores its FoodData Central ID and food-state description. US generic products, preparation yield and branded formulations can differ from what users buy. Nutrient totals are estimates for logged recipes. [USDA datasets](https://fdc.nal.usda.gov/download-datasets/) · [Licensing](https://fdc.nal.usda.gov/api-guide/#licensing).

The Indian Food Composition Tables and ICMR–NIN dietary guidelines informed the project brief. The seeded numeric data come from USDA. [Indian Food Composition Tables](https://www.nin.res.in/ebooks/IFCT2017.pdf) · [Dietary Guidelines for Indians](https://nin.res.in/dietaryguidelines/pdfjs/locale/DGI_2024.pdf).

`scripts/import_usda.py` reproduces the nutrient extract from the original SR Legacy CSV ZIP. `cravo.seed` loads the catalog and six regional sample price models. The sample prices are dated 24 November 2026 and expire after 180 days. They are indicative ingredient estimates. The local quote form lets users compare a personally entered all-in price with the home-cooking estimate. It does not contact retailers.

For refreshed prices, run `uv run python -m cravo.seed --prices /absolute/path/prices.json` from `apps/api`. Provide a JSON list with `ingredient_id`, `city`, `observed_on` (ISO date), `paise_per_kg`, and `source`. Preserve the actual date and identify where the value came from. The engine chooses the newest applicable quote for each ingredient.

The supplied Phase 2 thali image and additional generated recipe photography are illustrative. The original evaluation documents are preserved. Frontend research included Next.js App Router, shadcn/ui primitives and React Bits list motion. The app uses semantic controls and its own reduced-motion-aware result reveal. [Next.js setup](https://nextjs.org/docs/app/getting-started/installation) · [React Bits terms](https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md) · [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output).

## Phase 3 extension

See the [Phase 6 commerce, catalogue and companion architecture](phase6.md) for the current retail-observation and quote flow.

The [Phase 3 handoff](phase3.md) records the additive migration, checkout normalization, companion actions, provider access, scheduling and testing.
