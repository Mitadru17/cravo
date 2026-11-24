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

## Configuration

Copy `.env.example` to `.env` at the project root to configure the API. Local SQLite and deterministic recommendations need no secrets.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy connection URL. PostgreSQL uses the `postgresql+psycopg://` scheme. |
| `CRAVO_ENV` | Defaults to development. Production requires PostgreSQL and HTTPS allowed origins, secures cookies and disables local demo sign-ups. |
| `CRAVO_ORIGINS` | Comma-separated browser origins. Defaults to localhost and 127.0.0.1 on port 3000. |
| `GEMINI_API_KEY` | Optional API-only credential. Demo accounts use templates. |
| `GEMINI_MODEL` | Optional model override. Defaults to `gemini-3.6-flash`. |
| `CRAVO_API_URL` | Next.js server environment at build time. Defaults to `http://127.0.0.1:8000`. Export it in the web environment or put it in `apps/web/.env.local`. |

For multi-host deployment, configure the web origin in `CRAVO_ORIGINS`, build Next.js with the FastAPI service URL, migrate the target database and run the web app behind HTTPS. The browser uses the web origin for all API calls.

## Demonstrate the project

1. Open **Try the demo** and choose Meera. Her sample profile uses a kettle and avoids peanuts.
2. Start a check-in with 10 minutes and a ₹50 cap. Open a match to inspect ingredients, portion, equipment, dated cost inputs, nutrition and projected balance.
3. Confirm a meal log. Use **Also record actual spending** only when recording a real or explicitly simulated transaction.
4. Open **Food budget**, **History** and **Settings** to show the updated ledger, nutrition and profile. The demo label identifies its sample transactions.
5. For the ₹3,000 acceptance case, register a fresh account, create a ₹3,000 budget and record ₹250. The balance is ₹2,750. Opening an estimated meal does not create an expense.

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

## Phase 3

Open **Compare** to evaluate pantry cooking, groceries and recorded prepared meals. **Kitchen** holds pantry quantities, the weekly plan and reminders. **Explore** includes live educational TheMealDB discovery, saved recipes and cooking mode. The floating **Ask Cravo** companion works with text, optional browser speech and reviewed actions.

See [Phase 3 handoff](docs/phase3.md) for the demo, provider permissions, setup, known limits and verification.
