import os
import sys
from datetime import datetime
from ipaddress import ip_address
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.engine import URL, make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

_here = Path(__file__).resolve()
ROOT = (
    _here.parents[3]
    if len(_here.parents) > 3 and (_here.parents[3] / "apps" / "api").is_dir()
    else _here.parents[1]
)
# Offline is explicit process configuration: do not load a production .env
# or inherit its database credentials. Never enable this mode on a hosted app.
OFFLINE = os.getenv("CRAVO_OFFLINE") == "1"
if not OFFLINE:
    load_dotenv(ROOT / ".env")
_default_db = (
    Path("/tmp/cravo.db") if os.getenv("VERCEL") and not os.access(ROOT, os.W_OK) else ROOT / "cravo.db"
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
if OFFLINE:
    if PRODUCTION or os.getenv("VERCEL") == "1":
        raise RuntimeError("Offline demo is available only on a local machine.")
    offline_path = Path(os.getenv("CRAVO_OFFLINE_DB") or ROOT / ".cravo-offline" / "cravo.db").resolve()
    offline_path.parent.mkdir(parents=True, exist_ok=True)
    DATABASE_URL = URL.create("sqlite", database=str(offline_path)).render_as_string(hide_password=False)

    def allow_local(host):
        if host in (None, "", "localhost", b"localhost"):
            return True
        try:
            return ip_address(host).is_loopback
        except (TypeError, ValueError):
            return False

    def block_external_sockets(name, args):
        # Provider functions fail fast as well. This final process-level guard
        # prevents accidental DNS or TCP/UDP use if a future provider forgets.
        # Loopback and local Unix IPC remain usable for the local web/API pair.
        if name in {
            "socket.getaddrinfo",
            "socket.gethostbyname",
            "socket.gethostbyname_ex",
            "socket.gethostbyaddr",
        }:
            if args and not allow_local(args[0]):
                raise OSError("External networking is disabled in Cravo offline mode.")
        elif name in {"socket.connect", "socket.sendto"}:
            address = args[1] if len(args) > 1 else None
            if isinstance(address, tuple) and address and not allow_local(address[0]):
                raise OSError("External networking is disabled in Cravo offline mode.")

    sys.addaudithook(block_external_sockets)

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
if OFFLINE:
    ORIGINS = ["http://127.0.0.1:3000", "http://localhost:3000"]
    if os.getenv("CRAVO_ENV") == "test":
        ORIGINS += ["http://127.0.0.1:3011", "http://localhost:3011"]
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
