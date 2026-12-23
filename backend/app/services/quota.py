"""What one person may keep on the server."""

import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.tables import Project, Reference, Render


def room_left(db: Session, owner_id: uuid.UUID) -> None:
    """Refuses when the owner of a project has no room for more pictures."""
    used = 0
    for kind in (Render, Reference):
        size = func.coalesce(func.sum(func.octet_length(kind.picture)), 0)
        used += db.scalar(select(size).join(Project).where(Project.owner_id == owner_id)) or 0
    if used >= get_settings().most_picture_mb * 1_000_000:
        raise HTTPException(409, "There is no room for more pictures. Remove some first.")


def one_more_project(db: Session, owner_id: uuid.UUID) -> None:
    count = select(func.count()).select_from(Project).where(Project.owner_id == owner_id)
    if (db.scalar(count.where(Project.deleted_at.is_(None))) or 0) >= get_settings().most_projects:
        raise HTTPException(409, "You have as many projects as fit here. Remove some first.")
