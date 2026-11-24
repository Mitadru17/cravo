import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / ".env")
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{ROOT / 'cravo.db'}")
PRODUCTION = os.getenv("CRAVO_ENV") == "production"
ORIGINS = [
    value.strip()
    for value in os.getenv("CRAVO_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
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
