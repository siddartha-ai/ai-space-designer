import uuid
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, LargeBinary, String, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


def pk() -> Mapped[uuid.UUID]:
    return mapped_column(primary_key=True, default=uuid.uuid4)


def created() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = pk()
    email: Mapped[str] = mapped_column(String(254), unique=True)  # stored lower case
    name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str]
    created_at: Mapped[datetime] = created()


class LoginSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = created()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordReset(Base):
    """A link to choose a new password. Works once and not for long."""

    __tablename__ = "password_resets"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Attempt(Base):
    """One try at something that is limited, such as logging in."""

    __tablename__ = "attempts"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    key: Mapped[str] = mapped_column(String(64), index=True)
    until: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[uuid.UUID] = pk()
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(20))
    scene: Mapped[dict] = mapped_column(JSONB)
    # goes up with every saved scene, so that nobody overwrites changes they have not seen
    revision: Mapped[int] = mapped_column(default=1, server_default="1")
    budget: Mapped[dict | None] = mapped_column(JSONB)
    budget_revision: Mapped[int] = mapped_column(default=1, server_default="1")
    # the secret part of the read-only link; empty when there is none
    link: Mapped[str | None] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = created()
    updated_at: Mapped[datetime] = created()
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    owner: Mapped[User] = relationship()
    designs: Mapped[list["Design"]] = relationship(back_populates="project", passive_deletes=True)

    __table_args__ = (
        Index(
            "ix_projects_owner_recent",
            "owner_id",
            "updated_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )


class Design(Base):
    """A named copy of a project's scene, kept as it was when saved."""

    __tablename__ = "designs"
    id: Mapped[uuid.UUID] = pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    scene: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created()
    project: Mapped[Project] = relationship(back_populates="designs")


class Render(Base):
    """A rendered picture of a project, or one that is on its way."""

    __tablename__ = "renders"
    id: Mapped[uuid.UUID] = pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    engine: Mapped[str] = mapped_column(String(20))
    quality: Mapped[str] = mapped_column(String(20))
    width: Mapped[int]
    height: Mapped[int]
    setup: Mapped[dict] = mapped_column(JSONB)  # the camera and the light
    status: Mapped[str] = mapped_column(String(20), default="waiting", index=True)
    progress: Mapped[float] = mapped_column(default=0)
    message: Mapped[str | None] = mapped_column(String(200))
    seconds: Mapped[float | None]
    picture: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    picture_type: Mapped[str | None] = mapped_column(String(20))
    created_at: Mapped[datetime] = created()
    touched_at: Mapped[datetime] = created()


class Reference(Base):
    """A picture that a person added to a project as an example."""

    __tablename__ = "references"
    id: Mapped[uuid.UUID] = pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    subject: Mapped[str] = mapped_column(String(20))
    picture: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)  # always WebP
    width: Mapped[int]
    height: Mapped[int]
    reading: Mapped[dict | None] = mapped_column(JSONB)  # what the AI saw in it
    created_at: Mapped[datetime] = created()


class Member(Base):
    """Somebody who may see or change a project of another person."""

    __tablename__ = "members"
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(10))  # view or edit
    created_at: Mapped[datetime] = created()
    user: Mapped[User] = relationship()


class Invite(Base):
    """A link that makes one person a member. It is gone once it is used."""

    __tablename__ = "invites"
    id: Mapped[uuid.UUID] = pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    token: Mapped[str] = mapped_column(String(64), unique=True)
    role: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = created()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    project: Mapped[Project] = relationship()


class Presence(Base):
    """When somebody last had a project open."""

    __tablename__ = "presence"
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    seen_at: Mapped[datetime] = created()


class Version(Base):
    """How a project looked before a stretch of work, kept by itself."""

    __tablename__ = "versions"
    id: Mapped[uuid.UUID] = pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    scene: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created()


class Talk(Base):
    """One request to the assistant, and what it changed."""

    __tablename__ = "talks"
    id: Mapped[uuid.UUID] = pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    message: Mapped[str] = mapped_column(String(2000))
    reply: Mapped[str] = mapped_column(String(2000))
    changes: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created()
