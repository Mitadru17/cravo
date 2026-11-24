import os
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient

from alembic import command

scratch = TemporaryDirectory(prefix="cravo-api-test-")
os.environ["DATABASE_URL"] = os.environ.get(
    "CRAVO_TEST_DATABASE_URL", f"sqlite:///{Path(scratch.name) / 'tests.db'}"
)
os.environ["CRAVO_ENV"] = "test"
os.environ["GEMINI_API_KEY"] = ""

from cravo.config import SessionLocal, engine, today  # noqa: E402
from cravo.main import app, windows  # noqa: E402
from cravo.seed import seed_catalog  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    # PostgreSQL test URLs must point at an empty, disposable database.
    command.upgrade(config, "head")
    with SessionLocal.begin() as db:
        seed_catalog(db, sample_day=today())
    yield
    engine.dispose()


@pytest.fixture
def client():
    windows.clear()
    with TestClient(app) as client:
        yield client
