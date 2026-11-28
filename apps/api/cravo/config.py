import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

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
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{_default_db}")
PRODUCTION = os.getenv("CRAVO_ENV") == "production"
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
    DATABASE_URL.startswith("sqlite")
    or not ORIGINS
    or any(not value.startswith("https://") for value in ORIGINS)
):
    raise RuntimeError("Production requires PostgreSQL and HTTPS CRAVO_ORIGINS.")

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")


SessionLocal = sessionmaker(engine, expire_on_commit=False)
IST = ZoneInfo("Asia/Kolkata")


def today():
    return datetime.now(IST).date()
