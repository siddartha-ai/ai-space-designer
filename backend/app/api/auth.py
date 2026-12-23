from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import COOKIE, CurrentUser, Db
from app.core.config import get_settings
from app.core.security import (
    hash_password,
    login_limiter,
    new_token,
    token_hash,
    verify_password,
)
from app.models.tables import LoginSession, User
from app.schemas.api import LoginIn, RegisterIn, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


def _open_session(db: Db, user: User, response: Response) -> None:
    settings, now, token = get_settings(), datetime.now(UTC), new_token()
    life = timedelta(days=settings.session_days)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    db.add(LoginSession(token_hash=token_hash(token), user_id=user.id, expires_at=now + life))
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(life.total_seconds()),
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/api",
    )


@router.post("/register", status_code=201)
def register(body: RegisterIn, db: Db, response: Response) -> UserOut:
    user = User(
        email=body.email.lower(), name=body.name, password_hash=hash_password(body.password)
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists.") from None
    _open_session(db, user, response)
    return UserOut.model_validate(user)


@router.post("/login")
def login(body: LoginIn, request: Request, db: Db, response: Response) -> UserOut:
    email = body.email.lower()
    key = f"{request.client.host if request.client else '-'}|{email}"
    if login_limiter.blocked(key):
        raise HTTPException(429, "Too many tries. Wait five minutes and try again.")
    user = db.scalar(select(User).where(User.email == email))
    if not verify_password(body.password, user.password_hash if user else None) or not user:
        login_limiter.hit(key)
        raise HTTPException(401, "That email and password do not match.")
    login_limiter.clear(key)
    _open_session(db, user, response)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204)
def logout(
    db: Db, response: Response, token: Annotated[str | None, Cookie(alias=COOKIE)] = None
) -> None:
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE, path="/api")


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)
