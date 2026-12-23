from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.main import app
from app.models.tables import PasswordReset
from app.services import mail

OLD, NEW = "correct horse", "battery staple"


@pytest.fixture
def links(monkeypatch):
    """The links that would have been sent"""
    sent = []
    monkeypatch.setattr(mail, "send_reset", lambda to, name, link: sent.append((to, link)))
    return sent


def log_in(password, email="ana@example.com"):
    c = TestClient(app)
    return c, c.post("/api/auth/login", json={"email": email, "password": password}).status_code


def ask(email="ana@example.com"):
    return TestClient(app).post("/api/auth/forgot", json={"email": email})


def test_a_forgotten_password_can_be_replaced_once(make_user, links):
    old = make_user()
    ask("Ana@Example.com")
    to, link = links[0]
    token = link.split("#")[1]
    assert to == "ana@example.com" and link.startswith("http://localhost:5173/reset#")
    c = TestClient(app)
    assert c.post("/api/auth/reset", json={"token": token, "password": "short"}).status_code == 422
    r = c.post("/api/auth/reset", json={"token": token, "password": NEW})
    assert r.status_code == 200 and c.get("/api/auth/me").json()["name"] == "Ana"
    # every other device is logged out, the old password and the link are finished
    assert old.get("/api/auth/me").status_code == 401
    assert log_in(OLD)[1] == 401 and log_in(NEW)[1] == 200
    assert c.post("/api/auth/reset", json={"token": token, "password": OLD}).status_code == 410


def test_nobody_learns_who_has_an_account(make_user, links):
    make_user()
    known, unknown = ask(), ask("nobody@example.com")
    assert known.json() == unknown.json() and known.status_code == unknown.status_code == 200
    assert len(links) == 1


def test_a_new_link_ends_the_old_one_and_links_get_too_old(make_user, links):
    make_user()
    ask()
    ask()
    first, second = (link.split("#")[1] for _, link in links)
    c = TestClient(app)
    assert c.post("/api/auth/reset", json={"token": first, "password": NEW}).status_code == 410
    with SessionLocal.begin() as db:
        db.execute(
            update(PasswordReset).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
    assert c.post("/api/auth/reset", json={"token": second, "password": NEW}).status_code == 410


def test_links_cannot_be_asked_for_endlessly(make_user, links):
    make_user()
    assert [ask().status_code for _ in range(6)] == [200] * 5 + [429]


def test_a_real_email_is_written(monkeypatch):
    sent = []

    class Server:
        def __init__(self, host, port, timeout):
            sent.append((host, port))

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def starttls(self, context):
            sent.append("tls")

        def login(self, *who):
            sent.append(who)

        def send_message(self, m):
            sent.append((m["To"], m.get_content()))

    s = get_settings()
    for k, v in {"smtp_host": "mail.test", "mail_from": "a@b.test", "smtp_user": "u"}.items():
        monkeypatch.setattr(s, k, v)
    monkeypatch.setattr(mail.smtplib, "SMTP", Server)
    mail.send_reset("ana@example.com", "Ana", "https://x.test/reset#abc")
    assert sent[:3] == [("mail.test", 587), "tls", ("u", "")]
    assert sent[3][0] == "ana@example.com" and "https://x.test/reset#abc" in sent[3][1]


def test_profile(make_user):
    c = make_user()
    other, _ = log_in(OLD)
    assert c.patch("/api/auth/me", json={"name": " Ana Lima "}).json()["name"] == "Ana Lima"
    url = "/api/auth/password"
    assert c.post(url, json={"current": "wrong", "password": NEW}).status_code == 403
    assert c.post(url, json={"current": OLD, "password": NEW}).status_code == 204
    assert c.get("/api/auth/me").status_code == 200
    assert other.get("/api/auth/me").status_code == 401
    assert log_in(NEW)[1] == 200


def test_an_account_can_be_closed(make_user, scene):
    c = make_user()
    c.post("/api/projects", json={"name": "x", "category": "home", "scene": scene})
    assert c.post("/api/auth/close", json={"password": "wrong"}).status_code == 403
    assert c.post("/api/auth/close", json={"password": OLD}).status_code == 204
    assert c.get("/api/auth/me").status_code == 401 and log_in(OLD)[1] == 401
    assert make_user().get("/api/projects").json()["total_all"] == 0


def test_passwords_cannot_be_guessed_from_an_open_session(make_user):
    c = make_user()
    tries = [c.post("/api/auth/close", json={"password": "no"}).status_code for _ in range(20)]
    assert tries[0] == 403 and tries[-1] == 429
