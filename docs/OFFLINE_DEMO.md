# Cravo offline presentation (Windows)

The offline demo uses a separate local SQLite database, not Supabase. It has the
same catalog, sample accounts, ledger, meal planner, pantry and nutrition
calculations as the hosted project. No production records or credentials are
downloaded. External services are intentionally disabled; actual price/menu and
map references remain dated snapshots and are **not live checkout quotes**.

## Tonight, while connected to the internet

1. Ensure the latest repository is checked out. Install Node.js 22+ and
   [uv](https://docs.astral.sh/uv/getting-started/installation/) if they're missing.
2. Open PowerShell in the project folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\offline.ps1 -Prepare
   ```

   This installs locked Python/Node dependencies, builds the **offline** Next.js
   production bundle and migrates/seeds its private SQLite catalog. It makes no
   change to the deployed project. This preparation requires internet for
   packages, so do it before arriving at college.
3. Run the preflight if you want to verify after disconnecting:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\offline.ps1 -Preflight
   ```

4. Switch Wi-Fi off and perform the launch flow below once tonight. Open a
   demo account and verify Today, Discover, Compare, Budget, Pantry, Plan,
   Activity and Dadi. Download calendar reminders if desired. Keep the
   complete repo, `apps/api/.venv`, `apps/web/node_modules`,
   `apps/web/.next-offline` and `.cravo-offline` on the same computer;
   native dependencies are OS-specific, so do not copy Linux-built dependencies
   to Windows.

## At college (no internet needed)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\offline.ps1
```

Open **http://127.0.0.1:3000**, then **Try the demo** and pick a persona.
Keep PowerShell open; Ctrl+C stops both services. The script uses the installed
Python interpreter and Next.js executable directly, checks Node/local artifacts,
applies migrations and idempotently loads the catalog from disk. It deliberately
does not invoke a dependency installer at launch.

The API listens only at 127.0.0.1:8000; the web app proxies /api to that local
port. Offline mode does not read .env or use DATABASE_URL from the hosted app,
enforces SQLite and rejects external socket/DNS connections. The database is
`.cravo-offline/cravo.db` and stays on this PC. Demo accounts are independent
sample data; personal local accounts also remain separate from the hosted app.

## What works and what intentionally does not

- Local sign-up/sign-in and sample personas, home recommendations, profile/diets,
  ingredient/recipe search, cooking steps, log meals and nutrition, expenses and
  food budgets, pantry quantity/history and manual receipt entry, plan
  breakfast/lunch/dinner, calendar file exports and reminders.
- Dadi's local catalogue/account-based decision engine works without LLM access.
- Grocery/menu references use real dated bundled snapshots where available.
  A historical price is not today's stock, delivery fee, or checkout.
- Live AI photo recognition, unsaved external barcode/product search, online
  geocoding, Swiggy sign-in, live availability, external videos and live maps
  need internet. The app does not present live results as verified offline.
  Receipt/manual pantry entry and bundled map lists are alternatives.
- Calendar exports download locally; importing into Google Calendar itself
  requires the Google service later.

Do not run the prepare command while offline. If a preflight fails, keep the
previous successful build and resolve the missing artifact while online.
