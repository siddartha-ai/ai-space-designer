import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator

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


class ForgotIn(Strict):
    email: EmailStr


class ForgotOut(BaseModel):
    mail: bool  # whether this server can send email at all


class ResetIn(Strict):
    token: Annotated[str, Field(min_length=20, max_length=100)]
    password: Annotated[str, Field(min_length=10, max_length=200)]


class PasswordIn(Strict):
    current: Annotated[str, Field(min_length=1, max_length=200)]
    password: Annotated[str, Field(min_length=10, max_length=200)]


class ProfileIn(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class CloseIn(Strict):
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
    # the revision that the scene was made from
    revision: Annotated[int, Field(ge=1)] | None = None
    # keeps the design as it was in the history, because this replaces all of it
    replace: bool = False

    @model_validator(mode="after")
    def scene_has_revision(self) -> "ProjectPatch":
        if self.scene is not None and self.revision is None:
            raise ValueError("Send the revision that this scene was made from")
        return self


Role = Literal["owner", "edit", "view"]


class ProjectOut(Out):
    id: uuid.UUID
    name: str
    category: Category
    scene: Scene
    revision: int
    role: Role
    owner: str  # their name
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
