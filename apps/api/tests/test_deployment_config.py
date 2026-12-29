"""Hosted configuration must never silently open an ephemeral SQLite database."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

API = Path(__file__).resolve().parents[1]
# Only construct the engine; these tests must never contact a database.
INSPECT = """import json, sqlalchemy
captured = {}
original = sqlalchemy.create_engine
def create_engine(*args, **kwargs):
    captured.update(kwargs)
    return original(*args, **kwargs)
sqlalchemy.create_engine = create_engine
from cravo import config
print(json.dumps(dict(production=config.PRODUCTION, demo=config.ALLOW_DEMO,
    dialect=config.engine.url.drivername, origins=config.ORIGINS,
    pool=type(config.engine.pool).__name__, connect_args=captured.get("connect_args", {}))))
"""


def run_config(**settings):
    isolated = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("VERCEL", "CRAVO_")) and key != "DATABASE_URL"
    }
    isolated.update({"DATABASE_URL": "sqlite://", **settings})
    return subprocess.run(
        [sys.executable, "-c", INSPECT],
        cwd=API,
        env=isolated,
        text=True,
        capture_output=True,
    )


@pytest.mark.parametrize("env", ["production", "preview"])
def test_hosted_requires_persistent_database(env):
    result = run_config(VERCEL="1", VERCEL_ENV=env, VERCEL_URL="demo.example.com")
    assert result.returncode != 0
    assert "Production requires PostgreSQL" in result.stderr


def test_hosted_normalizes_postgres_uri_and_disables_prepared_statements():
    result = run_config(
        VERCEL="1",
        VERCEL_ENV="production",
        VERCEL_PROJECT_PRODUCTION_URL="demo.example.com",
        DATABASE_URL="postgres://test:password@localhost:6543/test?sslmode=verify-full",
    )
    assert result.returncode == 0, result.stderr
    config = json.loads(result.stdout)
    assert config == {
        "production": True,
        "demo": False,
        "dialect": "postgresql+psycopg",
        "origins": ["https://demo.example.com"],
        "pool": "NullPool",
        "connect_args": {"prepare_threshold": None, "sslmode": "verify-full"},
    }


def test_hosted_demo_opt_in_and_ssl_default():
    result = run_config(
        VERCEL="1",
        VERCEL_ENV="preview",
        VERCEL_URL="demo.example.com",
        DATABASE_URL="postgresql://test:password@localhost/test",
        CRAVO_ALLOW_DEMO="1",
    )
    assert result.returncode == 0, result.stderr
    config = json.loads(result.stdout)
    assert config["demo"] is True
    assert config["connect_args"]["sslmode"] == "require"


def test_hosted_rejects_unencrypted_postgres():
    result = run_config(
        VERCEL="1",
        VERCEL_ENV="production",
        VERCEL_URL="demo.example.com",
        DATABASE_URL="postgresql://test:password@localhost/test?sslmode=disable",
    )
    assert result.returncode != 0
    assert "encrypted connection" in result.stderr


def test_local_sqlite_demo_is_still_available():
    result = run_config()
    assert result.returncode == 0, result.stderr
    config = json.loads(result.stdout)
    assert config["production"] is False
    assert config["demo"] is True
    assert config["dialect"] == "sqlite"
