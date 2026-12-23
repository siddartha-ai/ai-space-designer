import os

# Tests use their own database, never the development one.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://spaces:spaces@localhost:5432/spaces_test"
)
os.environ["ALLOWED_ORIGINS"] = "http://localhost:5173"

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.db import engine  # noqa: E402
from app.core.security import login_limiter  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    assert engine.url.database.endswith("_test"), "refusing to clear a non-test database"
    with engine.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture(autouse=True)
def clean():
    login_limiter.clear()
    with engine.begin() as c:
        c.execute(text("TRUNCATE users CASCADE"))


@pytest.fixture
def make_user():
    def make(email="ana@example.com"):
        client = TestClient(app)
        r = client.post(
            "/api/auth/register",
            json={"name": "Ana", "email": email, "password": "correct horse"},
        )
        assert r.status_code == 201, r.text
        return client

    return make


@pytest.fixture
def scene():
    surface = {"material": "wood", "color": "#bb8a58", "tile_cm": 0}
    return {
        "version": 1,
        "units": "m",
        "rooms": [
            {
                "id": "r1",
                "name": "Main",
                "size": {"length": 5, "width": 4, "height": 2.8},
                "floor": surface,
                "walls": surface,
                "ceiling": surface,
            }
        ],
        "objects": [{"id": "o1", "kind": "sofa", "room_id": "r1", "x": 0, "z": 1}],
        "lighting": {"preset": "day"},
    }
