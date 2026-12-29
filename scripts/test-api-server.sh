#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../apps/api"
db_dir="$(mktemp -d -t cravo-browser.XXXXXXXX)"
trap 'rm -f "$db_dir/test.db" "$db_dir/test.db-wal" "$db_dir/test.db-shm"; rmdir "$db_dir"' EXIT
export DATABASE_URL="sqlite:///$db_dir/test.db"
export CRAVO_ENV=test
uv_options=()
if [ "${CRAVO_OFFLINE:-}" = "1" ]; then
    export CRAVO_OFFLINE_DB="$db_dir/test.db"
    uv_options=(--offline --no-sync)
fi
export CRAVO_ORIGINS=http://127.0.0.1:3011
export GEMINI_API_KEY=
export OPENROUTER_API_KEY=
export YOUTUBE_API_KEY=
export REWALTO_API_KEY=
uv run "${uv_options[@]}" alembic upgrade head
uv run "${uv_options[@]}" python - <<'PYTESTSEED'
from cravo.config import SessionLocal, today
from cravo.seed import seed_catalog

with SessionLocal.begin() as db:
    seed_catalog(db, sample_day=today())
PYTESTSEED
uv run "${uv_options[@]}" uvicorn cravo.main:app --host 127.0.0.1 --port 8011 &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true; wait "$api_pid" || true' INT TERM
wait "$api_pid"
