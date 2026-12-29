import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

_here = Path(__file__).resolve()
ROOT = (
    _here.parents[3]
    if len(_here.parents) > 3 and (_here.parents[3] / "apps" / "api").is_dir()
    else _here.parents[1]
)
load_dotenv(ROOT / ".env")
_default_db = (
    Path("/tmp/cravo.db")
    if os.getenv("VERCEL") and not os.access(ROOT, os.W_OK)
    else ROOT / "cravo.db"
)
DATABASE_URL = (os.getenv("DATABASE_URL") or f"sqlite:///{_default_db}").strip()
# Managed Postgres providers commonly issue a plain postgres:// URL. Pin the
# installed psycopg 3 dialect instead of letting SQLAlchemy choose psycopg2.
for _prefix in ("postgres://", "postgresql://"):
    if DATABASE_URL.startswith(_prefix):
        DATABASE_URL = "postgresql+psycopg://" + DATABASE_URL[len(_prefix) :]
        break
HOSTED = os.getenv("VERCEL_ENV") in {"production", "preview"} or (
    os.getenv("VERCEL") == "1" and os.getenv("VERCEL_ENV") != "development"
)
PRODUCTION = os.getenv("CRAVO_ENV") == "production" or HOSTED
ALLOW_DEMO = not PRODUCTION or os.getenv("CRAVO_ALLOW_DEMO") == "1"
_vercel_origins = (
    ",".join(
        f"https://{host}"
        for host in dict.fromkeys(
            os.getenv(name, "").strip()
            for name in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_BRANCH_URL", "VERCEL_URL")
        )
        if host
    )
    if os.getenv("VERCEL")
    else ""
)
ORIGINS = [
    value.strip()
    for value in os.getenv(
        "CRAVO_ORIGINS", _vercel_origins or "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if value.strip()
]
if PRODUCTION and (
    not DATABASE_URL.startswith("postgresql+psycopg://")
    or not ORIGINS
    or any(not value.startswith("https://") for value in ORIGINS)
):
    raise RuntimeError("Production requires PostgreSQL and HTTPS CRAVO_ORIGINS.")

_engine_options = {"pool_pre_ping": True}
if HOSTED and DATABASE_URL.startswith("postgresql+psycopg://"):
    # A serverless invocation must not retain a process pool of connections.
    # Supabase transaction mode also does not support prepared statements.
    sslmode = make_url(DATABASE_URL).query.get("sslmode", "require")
    if sslmode not in {"require", "verify-ca", "verify-full"}:
        raise RuntimeError("Hosted PostgreSQL requires an encrypted connection.")
    _engine_options.update(
        poolclass=NullPool,
        connect_args={"prepare_threshold": None, "sslmode": sslmode},
    )
engine = create_engine(DATABASE_URL, **_engine_options)
if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")


SessionLocal = sessionmaker(engine, expire_on_commit=False)
IST = ZoneInfo("Asia/Kolkata")


def today():
    return datetime.now(IST).date()
