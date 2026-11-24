#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
project_dir="$PWD"
cd "$project_dir/apps/api"
uv sync --locked
uv run alembic upgrade head
uv run python -m cravo.seed
cd "$project_dir/apps/web"
if [ ! -x node_modules/.bin/next ]; then
    npm ci
fi
(cd "$project_dir/apps/api" && exec uv run uvicorn cravo.main:app --host 127.0.0.1 --port 8000 --reload) &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true; wait "$api_pid" || true' EXIT
npm run dev -- --hostname 127.0.0.1
