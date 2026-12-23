import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address, ip_network
from threading import BoundedSemaphore

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models.tables import Attempt

_hasher = PasswordHasher()
# Checked when the email is unknown, so both cases take about the same time.
_DUMMY = _hasher.hash(secrets.token_hex(16))
# Each check takes 64 MB of memory for a moment, so only a few happen at once.
_room = BoundedSemaphore(4)


def hash_password(password: str) -> str:
    with _room:
        return _hasher.hash(password)


def verify_password(password: str, stored: str | None) -> bool:
    try:
        with _room:
            return _hasher.verify(stored or _DUMMY, password) and stored is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class RateLimiter:
    """Counts tries per key in the database, so that all server processes count together.

    Keys can hold an email or a network address, so only their hash is stored."""

    def __init__(self, name: str, limit: int, window: timedelta) -> None:
        self.name, self.limit, self.window = name, limit, window

    def _key(self, key: str) -> str:
        return token_hash(f"{self.name}|{key}")

    def take(self, db: Session, key: str) -> bool:
        """Counts one try. False when there were too many; that try is then not counted.

        Counting comes before looking, so many tries at the same moment cannot slip through.
        This saves what is open in the session."""
        now, hashed = datetime.now(UTC), self._key(key)
        attempt = Attempt(key=hashed, until=now + self.window)
        db.add(attempt)
        db.commit()
        count = select(func.count()).select_from(Attempt)
        if (db.scalar(count.where(Attempt.key == hashed, Attempt.until > now)) or 0) <= self.limit:
            return True
        db.delete(attempt)
        db.commit()
        return False

    def clear(self, db: Session, key: str) -> None:
        db.execute(delete(Attempt).where(Attempt.key == self._key(key)))
        db.commit()


SHORT, HOUR, DAY = timedelta(minutes=5), timedelta(hours=1), timedelta(days=1)
login_limiter = RateLimiter("login", 8, SHORT)
# one address that tries many accounts
login_from_limiter = RateLimiter("login from", 100, SHORT)
reset_limiter = RateLimiter("reset", 5, HOUR)


def came_from(request: Request) -> str:
    """The network address of a visitor. An IPv6 connection has many, so its network counts."""
    host = request.client.host if request.client else "-"
    try:
        ip = ip_address(host)
    except ValueError:
        return host
    return str(ip_network((ip, 64), strict=False)) if ip.version == 6 else host
