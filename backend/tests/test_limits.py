"""What keeps the server standing: limits, order of checks, tidying up, and what the log says."""

import asyncio
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select, update

from app.core.config import Settings, get_settings
from app.core.db import SessionLocal, engine
from app.core.security import HOUR, RateLimiter
from app.main import app
from app.models.tables import Attempt, Project, Reference, Render
from app.services import renders
from app.services.tidy import tidy


@pytest.fixture
def project(make_user, scene):
    c = make_user()
    body = {"name": "Beach", "category": "home", "scene": scene}
    return c, c.post("/api/projects", json=body).json()["id"]


def test_tries_at_the_same_moment_are_all_counted():
    limiter = RateLimiter("test", 5, HOUR)

    def one(_):
        with SessionLocal() as db:
            return limiter.take(db, "ana@example.com")

    with ThreadPoolExecutor(12) as pool:
        assert sum(pool.map(one, range(40))) <= 5
    with SessionLocal() as db:
        while limiter.take(db, "ana@example.com"):
            pass
        left = select(func.count()).select_from(Attempt)
        assert db.scalar(left) == 5
        assert limiter.take(db, "bo@example.com")
        assert RateLimiter("other", 5, HOUR).take(db, "ana@example.com")
        assert not any("@" in key for key in db.scalars(select(Attempt.key)))
        db.execute(update(Attempt).values(until=datetime.now(UTC)))
        db.commit()
        assert limiter.take(db, "ana@example.com")


def test_accounts_from_one_place_are_limited(make_user, monkeypatch):
    monkeypatch.setattr(get_settings(), "most_sign_ups", 2)
    make_user("a@example.com")
    make_user("b@example.com")
    body = {"name": "C", "email": "c@example.com", "password": "correct horse"}
    assert TestClient(app).post("/api/auth/register", json=body).status_code == 429


def test_strangers_cannot_send_big_files():
    """The answer comes before a single byte of the file was read."""
    sent = []

    async def receive():
        raise AssertionError("read the body of somebody who is not logged in")

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "PUT",
        "path": "/api/renders/7f0c0f3e-0000-4000-8000-000000000000/model",
        "raw_path": b"",
        "query_string": b"",
        "scheme": "http",
        "server": ("test", 80),
        "client": ("1.2.3.4", 1),
        "headers": [(b"content-length", b"70000000")],
    }
    asyncio.run(app(scope, receive, send))
    assert sent[0]["status"] == 401


def test_how_much_one_person_keeps(project, monkeypatch, scene):
    c, pid = project
    monkeypatch.setattr(get_settings(), "most_projects", 1)
    body = {"name": "Two", "category": "home", "scene": scene}
    assert c.post("/api/projects", json=body).status_code == 409
    assert c.post(f"/api/projects/{pid}/copy").status_code == 409
    with SessionLocal() as db:
        row = {"project_id": pid, "name": "x", "subject": "room", "width": 9, "height": 9}
        db.add(Reference(picture=b"0" * 1_000_000, **row))
        db.commit()
    monkeypatch.setattr(get_settings(), "most_picture_mb", 1)
    assert c.post(f"/api/projects/{pid}/references", content=b"x").status_code == 409


def test_tidy(project):
    _, pid = project
    now, row = datetime.now(UTC), {"name": "x", "engine": "browser", "quality": "high"}
    row |= {"width": 9, "height": 9, "setup": {}, "project_id": pid}
    with SessionLocal() as db:
        for status, days in (("waiting", 2), ("waiting", 0), ("done", 2)):
            db.add(Render(status=status, created_at=now - timedelta(days=days), **row))
        db.commit()
        tidy(db)
        assert sorted(db.scalars(select(Render.status))) == ["done", "waiting"]
        db.execute(update(Project).values(deleted_at=now - timedelta(days=29)))
        tidy(db)
        assert db.scalar(select(func.count()).select_from(Project)) == 1
        db.execute(update(Project).values(deleted_at=now - timedelta(days=31)))
        tidy(db)
        assert db.scalar(select(func.count()).select_from(Project)) == 0


def test_only_one_picture_at_a_time_with_several_processes(project):
    _, pid = project
    row = {"name": "x", "engine": "cycles", "quality": "high", "width": 9, "height": 9}
    with SessionLocal() as db:
        for _ in range(3):
            db.add(Render(status="queued", setup={}, project_id=pid, **row))
        db.commit()
    with ThreadPoolExecutor(6) as pool:
        taken = [j for j in pool.map(lambda _: renders._take(), range(6)) if j]
    assert len(taken) == 1


def test_lists_ask_the_database_the_same_few_things(make_user, scene):
    c, asked = make_user(), []

    def count(*_):
        asked.append(1)

    def fill(n):
        for i in range(n):
            body = {"name": f"P{i}", "category": "home", "scene": scene}
            pid = c.post("/api/projects", json=body).json()["id"]
            c.post(f"/api/projects/{pid}/designs", json={"name": "D"})

    def cost(path):
        asked.clear()
        assert c.get(path).status_code == 200
        return len(asked)

    event.listen(engine, "before_cursor_execute", count)
    try:
        fill(1)
        few = [cost("/api/projects"), cost("/api/designs")]
        fill(6)
        assert [cost("/api/projects"), cost("/api/designs")] == few
    finally:
        event.remove(engine, "before_cursor_execute", count)


def test_the_log_keeps_secrets_out(project, caplog):
    c, pid = project
    key = c.put(f"/api/projects/{pid}/sharing/link").json()["link"]
    caplog.clear()
    with caplog.at_level(logging.INFO, "spaces.access"):
        c.get(f"/api/shared/{key}")
        c.get("/api/projects", params={"q": "private words"})
        c.get(f"/api/nothing/{key}")
    assert key not in caplog.text and "private words" not in caplog.text and pid not in caplog.text
    assert "GET /api/shared/{key} 200" in caplog.text and "404" in caplog.text


def test_secure_cookies_follow_the_address():
    def secure(**given):
        return Settings(_env_file=None, database_url="x", **given).secure

    assert secure(allowed_origins="https://a.example")
    assert not secure(allowed_origins="http://localhost:5173")
    assert secure(allowed_origins="http://localhost:5173", cookie_secure=True)


@pytest.mark.parametrize("bad", ["' OR 1=1 --", "%' ; DROP TABLE users; --", "\\", "_", "%"])
def test_searching_is_only_searching(project, bad):
    c, _ = project
    assert c.get("/api/projects", params={"q": bad}).json()["items"] == []
    assert c.get("/api/designs", params={"q": bad}).json()["items"] == []
    assert len(c.get("/api/projects").json()["items"]) == 1
