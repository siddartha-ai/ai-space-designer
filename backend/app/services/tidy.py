"""Removes what nobody needs any more. Runs when somebody logs in, so it needs no clock."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models.tables import Attempt, Invite, LoginSession, PasswordReset, Project, Render

DELETED_KEPT = timedelta(days=30)


def tidy(db: Session) -> None:
    """Leaves saving to the caller."""
    now = datetime.now(UTC)
    db.execute(delete(Attempt).where(Attempt.until < now))
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    db.execute(delete(PasswordReset).where(PasswordReset.expires_at < now))
    db.execute(delete(Invite).where(Invite.expires_at < now))
    # a picture that was announced and never sent, or stopped
    old = Render.created_at < now - timedelta(days=1)
    db.execute(delete(Render).where(Render.status.in_(("waiting", "cancelled")), old))
    # somebody who deletes a project wants it gone; until then it can be brought back
    db.execute(delete(Project).where(Project.deleted_at < now - DELETED_KEPT))
