import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select

from app.api.deps import CurrentUser, Db
from app.models.tables import Design, Project, User
from app.schemas.api import (
    Category,
    DesignIn,
    DesignOut,
    DesignPage,
    ProjectIn,
    ProjectOut,
    ProjectPage,
    ProjectPatch,
)
from app.schemas.budget import Budget

router = APIRouter(tags=["projects"])
Search = Annotated[str, Query(max_length=120)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]


def own_project(db: Db, user: User, project_id: uuid.UUID, deleted: bool = False) -> Project:
    """The person's own project, or 404. Someone else's project looks like a missing one."""
    project = db.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.owner_id == user.id,
            Project.deleted_at.is_not(None) if deleted else Project.deleted_at.is_(None),
        )
    )
    if not project:
        raise HTTPException(404, "Project not found.")
    return project


def _design_out(d: Design) -> DesignOut:
    return DesignOut(
        id=d.id,
        name=d.name,
        project_id=d.project_id,
        project_name=d.project.name,
        category=d.project.category,
        scene=d.scene,
        created_at=d.created_at,
    )


@router.get("/projects")
def list_projects(
    user: CurrentUser,
    db: Db,
    q: Search = "",
    category: Category | None = None,
    sort: Literal["recent", "newest", "oldest", "name"] = "recent",
    limit: Limit = 24,
    offset: Offset = 0,
) -> ProjectPage:
    mine = [Project.owner_id == user.id, Project.deleted_at.is_(None)]
    match = list(mine)
    if q.strip():
        match.append(Project.name.icontains(q.strip(), autoescape=True))
    if category:
        match.append(Project.category == category)
    order = {
        "recent": Project.updated_at.desc(),
        "newest": Project.created_at.desc(),
        "oldest": Project.created_at.asc(),
        "name": func.lower(Project.name).asc(),
    }[sort]
    rows = db.scalars(
        select(Project).where(*match).order_by(order, Project.id).limit(limit).offset(offset)
    ).all()
    count = select(func.count()).select_from(Project)
    return ProjectPage(
        items=[ProjectOut.model_validate(p) for p in rows],
        total=db.scalar(count.where(*match)) or 0,
        total_all=db.scalar(count.where(*mine)) or 0,
    )


@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, user: CurrentUser, db: Db) -> ProjectOut:
    project = Project(
        owner_id=user.id, name=body.name, category=body.category, scene=body.scene.model_dump()
    )
    db.add(project)
    db.commit()
    return ProjectOut.model_validate(project)


@router.get("/projects/{project_id}")
def get_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> ProjectOut:
    return ProjectOut.model_validate(own_project(db, user, project_id))


@router.patch("/projects/{project_id}")
def update_project(
    project_id: uuid.UUID, body: ProjectPatch, user: CurrentUser, db: Db
) -> ProjectOut:
    project = own_project(db, user, project_id)
    if body.name is not None:
        project.name = body.name
    if body.category is not None:
        project.category = body.category
    if body.scene is not None:
        project.scene = body.scene.model_dump()
    project.updated_at = datetime.now(UTC)
    db.commit()
    return ProjectOut.model_validate(project)


@router.get("/projects/{project_id}/budget")
def get_budget(project_id: uuid.UUID, user: CurrentUser, db: Db) -> Budget:
    return Budget.model_validate(own_project(db, user, project_id).budget or {})


@router.put("/projects/{project_id}/budget")
def save_budget(project_id: uuid.UUID, body: Budget, user: CurrentUser, db: Db) -> Budget:
    own_project(db, user, project_id).budget = body.model_dump()
    db.commit()
    return body


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> None:
    """Hides the project; it can be brought back with /restore."""
    own_project(db, user, project_id).deleted_at = datetime.now(UTC)
    db.commit()


@router.post("/projects/{project_id}/restore")
def restore_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> ProjectOut:
    project = own_project(db, user, project_id, deleted=True)
    project.deleted_at = None
    db.commit()
    return ProjectOut.model_validate(project)


@router.post("/projects/{project_id}/designs", status_code=201)
def save_design(project_id: uuid.UUID, body: DesignIn, user: CurrentUser, db: Db) -> DesignOut:
    """Keeps a copy of the project's scene as it is now."""
    project = own_project(db, user, project_id)
    design = Design(project=project, name=body.name, scene=project.scene)
    db.add(design)
    db.commit()
    return _design_out(design)


@router.get("/designs")
def list_designs(
    user: CurrentUser, db: Db, q: Search = "", limit: Limit = 24, offset: Offset = 0
) -> DesignPage:
    mine = [Project.owner_id == user.id, Project.deleted_at.is_(None)]
    match = list(mine)
    if q.strip():
        text = q.strip()
        match.append(
            Design.name.icontains(text, autoescape=True)
            | Project.name.icontains(text, autoescape=True)
        )
    rows = db.scalars(
        select(Design)
        .join(Design.project)
        .where(*match)
        .order_by(Design.created_at.desc(), Design.id)
        .limit(limit)
        .offset(offset)
    ).all()
    count = select(func.count()).select_from(Design).join(Design.project)
    return DesignPage(
        items=[_design_out(d) for d in rows],
        total=db.scalar(count.where(*match)) or 0,
        total_all=db.scalar(count.where(*mine)) or 0,
    )


def _own_design(db: Db, user: User, design_id: uuid.UUID) -> Design:
    design = db.scalar(
        select(Design)
        .join(Design.project)
        .where(Design.id == design_id, Project.owner_id == user.id, Project.deleted_at.is_(None))
    )
    if not design:
        raise HTTPException(404, "Saved design not found.")
    return design


@router.get("/designs/{design_id}")
def get_design(design_id: uuid.UUID, user: CurrentUser, db: Db) -> DesignOut:
    return _design_out(_own_design(db, user, design_id))


@router.delete("/designs/{design_id}", status_code=204)
def delete_design(design_id: uuid.UUID, user: CurrentUser, db: Db) -> None:
    db.delete(_own_design(db, user, design_id))
    db.commit()
