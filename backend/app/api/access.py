"""Who may do what with a project. Every route that touches a project goes through `reach`."""

import uuid
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import select

from app.api.deps import Db
from app.models.tables import Member, Project, User

Need = Literal["view", "edit", "own"]
RANK = {"view": 0, "edit": 1, "own": 2, "owner": 2}


def role_in(db: Db, user: User, project: Project) -> str | None:
    if project.owner_id == user.id:
        return "owner"
    member = db.get(Member, (project.id, user.id))
    return member.role if member else None


def reach(
    db: Db,
    user: User,
    project_id: uuid.UUID,
    need: Need,
    deleted: bool = False,
    lock: bool = False,
) -> tuple[Project, str]:
    """The project and the person's role in it.

    A project that was not shared with somebody looks like a missing one."""
    query = select(Project).where(
        Project.id == project_id,
        Project.deleted_at.is_not(None) if deleted else Project.deleted_at.is_(None),
    )
    project = db.scalar(query.with_for_update() if lock else query)
    role = project and role_in(db, user, project)
    if not project or not role:
        raise HTTPException(404, "Project not found.")
    if RANK[role] < RANK[need]:
        raise HTTPException(
            403,
            "Only the owner can do this."
            if need == "own"
            else "You can look at this project, but not change it.",
        )
    return project, role
