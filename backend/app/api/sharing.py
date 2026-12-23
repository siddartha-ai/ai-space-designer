"""Links, members, working on one project together, and its history."""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from app.api.access import reach, role_in
from app.api.deps import CurrentUser, Db
from app.api.projects import copy_for, project_out
from app.core.security import new_token
from app.models.tables import Invite, Member, Presence, Project, Talk, User, Version
from app.schemas.api import ProjectOut
from app.schemas.share import (
    InvitedOut,
    InviteOut,
    MemberOut,
    RoleIn,
    SharedOut,
    SharingOut,
    SyncOut,
    TalkIn,
    TalkOut,
    VersionOut,
    VersionScene,
)

router = APIRouter(tags=["sharing"])
INVITE_LIFE, HERE = timedelta(days=14), timedelta(seconds=25)
MOST_MEMBERS, MOST_INVITES, MOST_TALKS = 30, 20, 200


# ---------- the owner's side


@router.get("/projects/{project_id}/sharing")
def sharing(project_id: uuid.UUID, user: CurrentUser, db: Db) -> SharingOut:
    project, _ = reach(db, user, project_id, "own")
    members = db.scalars(
        select(Member).where(Member.project_id == project.id).order_by(Member.created_at)
    )
    invites = db.scalars(
        select(Invite)
        .where(Invite.project_id == project.id, Invite.expires_at > datetime.now(UTC))
        .order_by(Invite.created_at)
    )
    return SharingOut(
        link=project.link,
        members=[
            MemberOut(id=m.user_id, name=m.user.name, email=m.user.email, role=m.role)
            for m in members
        ],
        invites=[InviteOut.model_validate(i) for i in invites],
    )


@router.put("/projects/{project_id}/sharing/link")
def turn_link_on(project_id: uuid.UUID, user: CurrentUser, db: Db) -> SharingOut:
    project, _ = reach(db, user, project_id, "own", lock=True)
    project.link = project.link or new_token()
    db.commit()
    return sharing(project_id, user, db)


@router.delete("/projects/{project_id}/sharing/link")
def turn_link_off(project_id: uuid.UUID, user: CurrentUser, db: Db) -> SharingOut:
    """The old address never works again; turning the link on makes a new one."""
    reach(db, user, project_id, "own", lock=True)[0].link = None
    db.commit()
    return sharing(project_id, user, db)


@router.post("/projects/{project_id}/invites", status_code=201)
def invite(project_id: uuid.UUID, body: RoleIn, user: CurrentUser, db: Db) -> SharingOut:
    project, _ = reach(db, user, project_id, "own", lock=True)
    now = datetime.now(UTC)
    db.execute(delete(Invite).where(Invite.project_id == project.id, Invite.expires_at < now))
    waiting = select(func.count()).select_from(Invite).where(Invite.project_id == project.id)
    if (db.scalar(waiting) or 0) >= MOST_INVITES:
        raise HTTPException(409, "There are many unused invitations. Remove some first.")
    db.add(
        Invite(
            project_id=project.id, token=new_token(), role=body.role, expires_at=now + INVITE_LIFE
        )
    )
    db.commit()
    return sharing(project_id, user, db)


@router.delete("/projects/{project_id}/invites/{invite_id}")
def take_back(project_id: uuid.UUID, invite_id: uuid.UUID, user: CurrentUser, db: Db) -> SharingOut:
    project, _ = reach(db, user, project_id, "own")
    db.execute(delete(Invite).where(Invite.id == invite_id, Invite.project_id == project.id))
    db.commit()
    return sharing(project_id, user, db)


@router.patch("/projects/{project_id}/members/{user_id}")
def change_role(
    project_id: uuid.UUID, user_id: uuid.UUID, body: RoleIn, user: CurrentUser, db: Db
) -> SharingOut:
    project, _ = reach(db, user, project_id, "own")
    member = db.get(Member, (project.id, user_id))
    if not member:
        raise HTTPException(404, "This person is not in the project any more.")
    member.role = body.role
    db.commit()
    return sharing(project_id, user, db)


@router.delete("/projects/{project_id}/members/{user_id}", status_code=204)
def remove_member(project_id: uuid.UUID, user_id: uuid.UUID, user: CurrentUser, db: Db) -> None:
    """The owner can remove anyone, and members can leave."""
    project, _ = reach(db, user, project_id, "view" if user_id == user.id else "own")
    db.execute(delete(Member).where(Member.project_id == project.id, Member.user_id == user_id))
    db.commit()


# ---------- the other side


def _by_link(db: Db, token: str) -> Project:
    project = db.scalar(select(Project).where(Project.link == token, Project.deleted_at.is_(None)))
    if not project:
        raise HTTPException(404, "This link does not work any more. Ask for a new one.")
    return project


@router.get("/shared/{key}")
def shared(key: str, db: Db) -> SharedOut:
    """The design behind a read-only link. Needs no account."""
    p = _by_link(db, key)
    return SharedOut(name=p.name, category=p.category, owner=p.owner.name, scene=p.scene)


@router.post("/shared/{key}/copy", status_code=201)
def copy_shared(key: str, user: CurrentUser, db: Db) -> ProjectOut:
    return project_out(copy_for(db, user, _by_link(db, key)), "owner")


def _by_invite(db: Db, token: str, lock: bool = False) -> Invite:
    query = (
        select(Invite)
        .join(Invite.project)
        .where(
            Invite.token == token,
            Invite.expires_at > datetime.now(UTC),
            Project.deleted_at.is_(None),
        )
    )
    invite = db.scalar(query.with_for_update(of=Invite) if lock else query)
    if not invite:
        raise HTTPException(404, "This invitation has been used or is too old. Ask for a new one.")
    return invite


@router.get("/invites/{key}")
def see_invite(key: str, user: CurrentUser, db: Db) -> InvitedOut:
    i = _by_invite(db, key)
    return InvitedOut(project=i.project.name, owner=i.project.owner.name, role=i.role)


@router.post("/invites/{key}")
def accept_invite(key: str, user: CurrentUser, db: Db) -> ProjectOut:
    i = _by_invite(db, key, lock=True)
    project, role = i.project, role_in(db, user, i.project)
    if role is None:
        count = select(func.count()).select_from(Member).where(Member.project_id == project.id)
        if (db.scalar(count) or 0) >= MOST_MEMBERS:
            raise HTTPException(409, "This project already has as many people as it can.")
        db.add(Member(project_id=project.id, user_id=user.id, role=i.role))
        role = i.role
    elif role == "view" and i.role == "edit":
        db.get_one(Member, (project.id, user.id)).role = role = "edit"
    # an owner who tries the link does not use it up
    if role != "owner":
        db.delete(i)
    db.commit()
    return project_out(project, role)


# ---------- working at the same time


@router.get("/projects/{project_id}/sync")
def sync(project_id: uuid.UUID, user: CurrentUser, db: Db, revision: int = Query(ge=0)) -> SyncOut:
    """Asked every few seconds by an open project: who else is here, and is there anything new?"""
    project, role = reach(db, user, project_id, "view")
    now = datetime.now(UTC)
    seen = insert(Presence).values(project_id=project.id, user_id=user.id, seen_at=now)
    db.execute(
        seen.on_conflict_do_update(index_elements=["project_id", "user_id"], set_={"seen_at": now})
    )
    others = db.scalars(
        select(User.name)
        .join(Presence, Presence.user_id == User.id)
        .where(Presence.project_id == project.id, User.id != user.id, Presence.seen_at > now - HERE)
        .order_by(User.name)
    ).all()
    db.commit()
    return SyncOut(
        revision=project.revision,
        name=project.name,
        category=project.category,
        role=role,
        others=list(others),
        project=project_out(project, role) if project.revision != revision else None,
    )


# ---------- history


@router.get("/projects/{project_id}/versions")
def versions(project_id: uuid.UUID, user: CurrentUser, db: Db) -> list[VersionOut]:
    project, _ = reach(db, user, project_id, "edit")
    rows = db.execute(
        select(Version.id, Version.created_at)
        .where(Version.project_id == project.id)
        .order_by(Version.created_at.desc())
    )
    return [VersionOut(id=i, created_at=at) for i, at in rows]


@router.get("/projects/{project_id}/versions/{version_id}")
def version(
    project_id: uuid.UUID, version_id: uuid.UUID, user: CurrentUser, db: Db
) -> VersionScene:
    project, _ = reach(db, user, project_id, "edit")
    v = db.scalar(select(Version).where(Version.id == version_id, Version.project_id == project.id))
    if not v:
        raise HTTPException(404, "This version is not kept any more.")
    return VersionScene.model_validate(v)


@router.get("/projects/{project_id}/talks")
def talks(project_id: uuid.UUID, user: CurrentUser, db: Db) -> list[TalkOut]:
    """What was asked of the assistant, oldest first."""
    project, _ = reach(db, user, project_id, "edit")
    rows = db.scalars(
        select(Talk).where(Talk.project_id == project.id).order_by(Talk.created_at.desc()).limit(30)
    ).all()
    return [TalkOut.model_validate(t) for t in reversed(rows)]


@router.post("/projects/{project_id}/talks", status_code=201)
def keep_talk(project_id: uuid.UUID, body: TalkIn, user: CurrentUser, db: Db) -> TalkOut:
    project, _ = reach(db, user, project_id, "edit")
    talk = Talk(project_id=project.id, user_id=user.id, **body.model_dump())
    db.add(talk)
    db.flush()
    old = (
        select(Talk.id)
        .where(Talk.project_id == project.id)
        .order_by(Talk.created_at.desc())
        .offset(MOST_TALKS)
    )
    db.execute(delete(Talk).where(Talk.id.in_(old)))
    db.commit()
    return TalkOut.model_validate(talk)
