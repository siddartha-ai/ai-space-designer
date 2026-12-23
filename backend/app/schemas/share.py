import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.api import Category, Out, ProjectOut, Role
from app.schemas.scene import Scene, Strict

MemberRole = Literal["view", "edit"]


class RoleIn(Strict):
    role: MemberRole


class MemberOut(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    role: MemberRole


class InviteOut(Out):
    id: uuid.UUID
    token: str
    role: MemberRole
    expires_at: datetime


class SharingOut(BaseModel):
    link: str | None
    members: list[MemberOut]
    invites: list[InviteOut]


class SharedOut(BaseModel):
    """What anyone with the read-only link sees. No prices, pictures or addresses."""

    name: str
    category: Category
    owner: str
    scene: Scene


class InvitedOut(BaseModel):
    project: str
    owner: str
    role: MemberRole


class SyncOut(BaseModel):
    revision: int
    name: str
    category: Category
    role: Role
    others: list[str]  # names of the other people who have it open now
    project: ProjectOut | None  # only when it is newer than what was asked about


class VersionOut(Out):
    id: uuid.UUID
    created_at: datetime


class VersionScene(VersionOut):
    scene: Scene


Line = Annotated[str, Field(max_length=300)]


class TalkIn(Strict):
    message: Annotated[str, Field(min_length=1, max_length=2000)]
    reply: Annotated[str, Field(max_length=2000)]
    changes: Annotated[list[Line], Field(max_length=60)] = []


class TalkOut(Out):
    id: uuid.UUID
    message: str
    reply: str
    changes: list[str]
    created_at: datetime
