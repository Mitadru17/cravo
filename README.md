# Cravo

Cravo helps students and people cooking for themselves in India choose meals that fit their budget, available time, equipment and dietary restrictions. It records what they actually spend and estimates nutrition from the portions they log.

## Run locally

Requires Node.js 22 or later and [uv](https://docs.astral.sh/uv/) with Python 3.11–3.14. Run this from the project directory.

```bash
./scripts/dev.sh
```

Open [Cravo](http://127.0.0.1:3000) or [FastAPI documentation](http://127.0.0.1:8000/docs). The script installs locked dependencies, applies migrations, loads the catalog and starts both services. By default it stores data in `cravo.db` at the project root. Create an account for an empty ledger or choose **Try the demo** for an independent sample account.

Docker Compose is available for local PostgreSQL.

```bash
docker compose up -d --wait
export DATABASE_URL=postgresql+psycopg://cravo:cravo-local@127.0.0.1:5432/cravo
./scripts/dev.sh
```

You can also point `DATABASE_URL` at a PostgreSQL server you already operate. The application uses the same migrations in both databases.

For an internet-free Windows presentation, prepare and run the isolated local build using [Offline demo instructions](docs/OFFLINE_DEMO.md).

## Configuration

Copy `.env.example` to `.env` at the project root to configure the API. Local SQLite and deterministic recommendations need no secrets.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy connection URL. PostgreSQL uses the `postgresql+psycopg://` scheme. |
| `CRAVO_ENV` | Defaults to development. Production requires PostgreSQL and HTTPS allowed origins, and secures cookies. |
| `CRAVO_ORIGINS` | Comma-separated browser origins. Defaults to localhost and 127.0.0.1 on port 3000. |
| `CRAVO_ALLOW_DEMO` | Set to `1` to enable isolated 24-hour sample accounts in a hosted demo. Off by default in production. |
| `GEMINI_API_KEY` | Optional API-only credential. Demo accounts use templates. |
| `GEMINI_MODEL` | Optional model override. Defaults to the free-only Gemma 4 endpoint on the Gemini Developer API. |
| `CRAVO_API_URL` | Next.js server environment at build time. Defaults to `http://127.0.0.1:8000`. Export it in the web environment or put it in `apps/web/.env.local`. |

For multi-host deployment, configure the web origin in `CRAVO_ORIGINS`, build Next.js with the FastAPI service URL, migrate the target database and run the web app behind HTTPS. The browser uses the web origin for all API calls.

## Demonstrate the project

1. Open **Try the demo** and choose Aarav. On **Today**, enter “I have ₹120 and 20 minutes. Suggest something tasty.”
2. Try “Banana kettle oats under ₹100.” Expand the comparison to see the pantry checkout, ingredient value and sample canteen quote.
3. In **Discover**, search “Pad Thai” and save the result. Open an ingredient card for its pantry quantity, source nutrition and dated price.
4. Confirm a meal log when you eat. Use **Also record actual spending** to record a real or explicitly simulated transaction.
5. Open **Food budget**, **History** and **Profile** to review the account. The demo label identifies sample transactions.

## Verify

```bash
(cd apps/api && uv run pytest -q && uv run ruff check cravo tests alembic)
(cd apps/web && npm run lint && npm run typecheck && npm run build)
(cd apps/web && npx playwright install chromium && npm test)
```

Playwright starts both services on isolated ports and seeds a temporary database. To use installed Google Chrome, run `CRAVO_PLAYWRIGHT_CHANNEL=chrome npm test` from `apps/web`. To verify migrations and API behavior on PostgreSQL, set `CRAVO_TEST_DATABASE_URL` to an empty, disposable PostgreSQL database for the pytest invocation.

- [Architecture, API, and data provenance](docs/architecture.md)
- [Requirements and verification results](docs/requirements.md)
- [Original Phase 2 synopsis](Cravo_Phase_2_Mini_Project_Synopsis.pdf)
- [Original Phase 2 evaluation deck](Cravo_Phase_2_Mini_Project_Evaluation.pptx)

## Phase 4

**Today** matches a natural request with the account’s budget, pantry, diet and equipment. **Discover** combines recipes, saved dishes and ingredient lookup. **Plan** holds the weekly schedule and shopping list. **Ask Cravo** opens saved recipes, budget, ingredient details, cooking mode and videos, with review screens for expense and reminder drafts.

See the [Phase 4 implementation and verification notes](docs/phase4.md) and the [Phase 3 handoff](docs/phase3.md).

## Phase 5

Open **Pantry → Add groceries** to read a screenshot or receipt, recognize common produce, scan a barcode, or search the Food Graph. Review the rows before adding stock or any grocery expense. Ask **Dadi** for pantry meals and use **Plan** to preview several days using shared quantities.

See the [Phase 5 implementation, provider checks and Dadi asset contract](docs/phase5.md).

## Phase 6

Open **Compare** to see missing-food pack quantities, dated shelf observations and private prepared-food quotes. Set a real pincode for regional listings. Dadi lives beside the conversation controls and keeps her state as you navigate.

See the [Phase 6 implementation and verification](docs/phase6.md).

## Phase 7

[Implementation, live checks and screenshots](docs/phase7.md) cover the location picker, standalone grocery and prepared-food comparison, Local Markets, paginated Discover and Dadi’s voice controls. Open **Compare** from the signed-in navigation and use the location picker to set a delivery pincode.

## Final presentation deployment

The production app requires a PostgreSQL database. Apply all Alembic migrations and seed the catalog once before deploying. Never rely on a serverless SQLite file. For a Supabase transaction pooler use a server-only database URL with the SQLAlchemy psycopg 3 scheme and SSL. The deployed app uses a dedicated backend role with access to the unexposed `cravo` schema; browser clients never access the database directly. For maintenance, run migrations as the schema owner via an authorized database connection, then grant only the needed backend privileges on new tables. Do not expose this schema through the Data API.

The hosted demo is an opt-in sample account (expires within 24 hours), separate from ordinary registered accounts. Nutrition targets are user-entered; measured recipe/serving nutrition remains estimated, and budgets change only after confirmed spending. Prices retain dates and source labels. Historical or unavailable quotes are not presented as live delivery totals. Optional AI explanations never override feasibility filters or ledger arithmetic.
