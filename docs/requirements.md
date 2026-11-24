# Requirements and verification

The master brief is evaluated against the supplied Phase 2 workflow. The two Phase 2 originals remain the academic references.

| Source requirement | Implementation | Status |
| --- | --- | --- |
| Sign-in, private account data and editable onboarding | FastAPI Argon2id sessions, account-scoped queries, four-step Next.js onboarding and Settings | Verified |
| INR food budget and confirmed expense ledger | Alembic tables, monthly/custom periods, integer paise, daily caps, expense create/edit/delete, atomic meal and expense confirmation | Verified |
| Relational meal, ingredient, price and nutrition data | 40 seeded meals, 39 USDA ingredients, six cities, dated estimates and price import | Verified with sample prices |
| Feasibility before scoring and three distinct categories | `cravo/recommend.py`, deterministic diet/allergen/tool/time/cost filters, missing and stale data handling, normalized category weights | Verified |
| Meal and nutrition details | Recipe dialog, per-serving nutrient estimates, steps, tool list, price breakdown, optional vetted alternative, manual quote comparison | Verified |
| Check-in and feedback | Hunger, mood, time, current tools, temporary diet, pantry context and meal cap. Recent meal logs and ratings adjust ranking. | Verified |
| Analytics and mobile navigation | Budget usage, category totals, spending trends, estimates by day, meal history and mobile tabs | Verified |
| Natural-language assistant and optional AI | Validated local intent parser, bounded Gemini reason-tag integration and local templates | Local and mock-provider paths verified. Live provider call pending credentials. |
| Reminders and demonstration | Opt-in in-app check-in prompt, spending warnings and three isolated sample profiles | Implemented and locally exercised |
| Live delivery, quick commerce, kirana, mess and nearby discovery | Local quote comparison and dated price imports | Live feeds and maps pending authorized data |
| Meal planner, persistent pantry, receipts, localization and password recovery | Future product work | Outside the delivered core |
| Evaluator benchmarks | Automated compliance and financial acceptance checks, loopback API timing, responsive browser audits and Lighthouse | See below |

## Local verification on 24 November 2026

- **12 pytest cases passed on SQLite and 12 on PostgreSQL 18.7.** The suites apply Alembic migrations and seed relational data. Tests cover input validation, account isolation and deletion, retries and concurrent expenses, filter and ranking behavior, pricing, nutrition, and provider response validation and timeout fallback.
- **3 Chromium Playwright workflows passed.** They cover account creation, onboarding, check-in constraints, keyboard dismissal, quote comparison, meal and expense confirmation, analytics, consistent settings after reload, mobile navigation, recipe search, transaction editing and deletion, sign-in errors, and deterministic conversation.
- **Financial acceptance passed.** A ₹3,000 allocation and ₹250 actual expense yield ₹2,750. Browsing and check-in produce no transaction.
- **Feasibility acceptance passed.** Each of the three recommendations returned for the vegetarian, peanut-excluding, kettle-only, 10-minute and ₹50 case met all tested constraints.
- **Source checks passed.** Ruff, ESLint, TypeScript, Next.js production build, Alembic schema check and the documented local launcher.
- **Loopback recommendation latency.** Across 25 sequential SQLite-backed calls for the hostel demo with the model disabled, median latency was 65.0 ms and p95 was 78.2 ms. Timing excludes the browser and external services.
- **Responsive and accessibility review.** Chromium renders were inspected at widths between 320 and 1,440 px. No horizontal overflow was observed on the tested screens. The sampled axe WCAG A/AA rules had no remaining violations after the history date control was fixed.
- **Mobile Lighthouse on the public release landing page.** Performance 92, accessibility 100, best practices 100, and largest contentful paint 3.3 seconds, from one simulated Chromium run.
- **Field measurements pending.** Sample pricing needs local receipt comparisons before reporting price error. Formal usability sessions and multi-worker load tests were outside this verification.

Acceptance is based on local test results. A live Gemini call, public deployment and regional retail-price accuracy remain unverified.
