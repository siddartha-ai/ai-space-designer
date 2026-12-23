import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.schemas.scene import Scene, Strict

Category = Literal[
    "room",
    "home",
    "apartment",
    "cafe",
    "restaurant",
    "hotel",
    "office",
    "commercial",
    "building",
]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class RegisterIn(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    email: EmailStr
    password: Annotated[str, Field(min_length=10, max_length=200)]


class LoginIn(Strict):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=200)]


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(Out):
    id: uuid.UUID
    name: str
    email: str
    created_at: datetime


class ProjectIn(Strict):
    name: Name
    category: Category
    scene: Scene


class ProjectPatch(Strict):
    name: Name | None = None
    category: Category | None = None
    scene: Scene | None = None


class ProjectOut(Out):
    id: uuid.UUID
    name: str
    category: Category
    scene: Scene
    created_at: datetime
    updated_at: datetime


class ProjectPage(BaseModel):
    items: list[ProjectOut]
    total: int  # matches for this search
    total_all: int  # all the person's projects


class DesignIn(Strict):
    name: Name


class DesignOut(Out):
    id: uuid.UUID
    name: str
    project_id: uuid.UUID
    project_name: str
    category: Category
    scene: Scene
    created_at: datetime


class DesignPage(BaseModel):
    items: list[DesignOut]
    total: int
    total_all: int
