from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import COOKIE, CurrentUser, Db
from app.core.config import get_settings
from app.core.security import (
    HOUR,
    RateLimiter,
    came_from,
    hash_password,
    login_from_limiter,
    login_limiter,
    new_token,
    reset_limiter,
    token_hash,
    verify_password,
)
from app.models.tables import LoginSession, PasswordReset, User
from app.schemas.api import (
    CloseIn,
    ForgotIn,
    ForgotOut,
    LoginIn,
    PasswordIn,
    ProfileIn,
    RegisterIn,
    ResetIn,
    UserOut,
)
from app.services import mail
from app.services.tidy import tidy

router = APIRouter(prefix="/auth", tags=["auth"])
Token = Annotated[str | None, Cookie(alias=COOKIE)]
RESET_LIFE = timedelta(hours=1)


def _open_session(db: Db, user: User, response: Response) -> None:
    settings, now, token = get_settings(), datetime.now(UTC), new_token()
    life = timedelta(days=settings.session_days)
    tidy(db)
    db.add(LoginSession(token_hash=token_hash(token), user_id=user.id, expires_at=now + life))
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(life.total_seconds()),
        httponly=True,
        secure=settings.secure,
        samesite="lax",
        path="/api",
    )


@router.post("/register", status_code=201)
def register(body: RegisterIn, request: Request, db: Db, response: Response) -> UserOut:
    limiter = RateLimiter("sign up", get_settings().most_sign_ups, HOUR)
    if not limiter.take(db, came_from(request)):
        raise HTTPException(429, "Many accounts were made from here. Wait an hour and try again.")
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
    place = came_from(request)
    key = f"{place}|{email}"
    if not login_from_limiter.take(db, place) or not login_limiter.take(db, key):
        raise HTTPException(429, "Too many tries. Wait five minutes and try again.")
    user = db.scalar(select(User).where(User.email == email))
    if not verify_password(body.password, user.password_hash if user else None) or not user:
        raise HTTPException(401, "That email and password do not match.")
    login_limiter.clear(db, key)
    _open_session(db, user, response)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204)
def logout(db: Db, response: Response, token: Token = None) -> None:
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE, path="/api")


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.patch("/me")
def change_name(body: ProfileIn, user: CurrentUser, db: Db) -> UserOut:
    user.name = body.name
    db.commit()
    return UserOut.model_validate(user)


def _check_password(db: Db, user: User, password: str) -> None:
    key = f"own|{user.id}"
    if not login_limiter.take(db, key):
        raise HTTPException(429, "Too many tries. Wait five minutes and try again.")
    if not verify_password(password, user.password_hash):
        raise HTTPException(403, "That is not your password.")
    login_limiter.clear(db, key)


@router.post("/password", status_code=204)
def change_password(body: PasswordIn, user: CurrentUser, db: Db, token: Token = None) -> None:
    """Sets a new password and logs out every other device."""
    _check_password(db, user, body.current)
    user.password_hash = hash_password(body.password)
    db.execute(
        delete(LoginSession).where(
            LoginSession.user_id == user.id, LoginSession.token_hash != token_hash(token or "")
        )
    )
    db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    db.commit()


@router.post("/close", status_code=204)
def close_account(body: CloseIn, user: CurrentUser, db: Db, response: Response) -> None:
    """Removes the account with everything in it. This cannot be undone."""
    _check_password(db, user, body.password)
    db.execute(delete(User).where(User.id == user.id))
    db.commit()
    response.delete_cookie(COOKIE, path="/api")


@router.post("/forgot")
def forgot(body: ForgotIn, request: Request, db: Db, later: BackgroundTasks) -> ForgotOut:
    """Sends a link to choose a new password.

    The answer is the same whether or not there is an account."""
    email = body.email.lower()
    keys = [f"mail|{email}", f"from|{came_from(request)}"]
    if not all(reset_limiter.take(db, k) for k in keys):
        raise HTTPException(429, "Too many tries. Wait an hour and try again.")
    user, now, token = db.scalar(select(User).where(User.email == email)), datetime.now(UTC), ""
    if user:
        token = new_token()
        db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
        db.add(
            PasswordReset(
                token_hash=token_hash(token), user_id=user.id, expires_at=now + RESET_LIFE
            )
        )
        # after the #, so that it stays out of logs and is not passed on to other sites
        link = f"{get_settings().origins[0]}/reset#{token}"
        later.add_task(mail.send_reset, user.email, user.name, link)
    db.commit()
    return ForgotOut(mail=mail.available())


@router.post("/reset")
def reset(body: ResetIn, db: Db, response: Response) -> UserOut:
    """Sets a new password with the link from the email, and logs out every device."""
    row = db.scalar(
        select(PasswordReset)
        .where(
            PasswordReset.token_hash == token_hash(body.token),
            PasswordReset.expires_at > datetime.now(UTC),
        )
        .with_for_update()
    )
    if not row:
        raise HTTPException(410, "This link has been used or is too old. Ask for a new one.")
    user = db.get_one(User, row.user_id)
    user.password_hash = hash_password(body.password)
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    _open_session(db, user, response)
    return UserOut.model_validate(user)
