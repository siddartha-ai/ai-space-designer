import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import delete, func, select
from sqlalchemy.orm import contains_eager, joinedload

from app.api.access import reach
from app.api.deps import CurrentUser, Db
from app.models.tables import Design, Member, Project, User, Version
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
from app.schemas.budget import Budget, BudgetPage
from app.services.quota import one_more_project

router = APIRouter(tags=["projects"])
Search = Annotated[str, Query(max_length=120)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]
VERSION_EVERY, VERSIONS_KEPT = timedelta(minutes=10), 40


def project_out(p: Project, role: str) -> ProjectOut:
    return ProjectOut(
        id=p.id,
        name=p.name,
        category=p.category,
        scene=p.scene,
        revision=p.revision,
        role=role,
        owner=p.owner.name,
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


def keep_version(db: Db, project: Project, always: bool) -> None:
    """Keeps the scene as it was, unless that was done a short while ago."""
    last = db.scalar(
        select(Version)
        .where(Version.project_id == project.id)
        .order_by(Version.created_at.desc())
        .limit(1)
    )
    now = datetime.now(UTC)
    if last and not always and now - last.created_at < VERSION_EVERY:
        return
    db.add(Version(project_id=project.id, scene=project.scene, created_at=now))
    db.flush()
    old = (
        select(Version.id)
        .where(Version.project_id == project.id)
        .order_by(Version.created_at.desc())
        .offset(VERSIONS_KEPT)
    )
    db.execute(delete(Version).where(Version.id.in_(old)))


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
    shared: bool = False,
    limit: Limit = 24,
    offset: Offset = 0,
) -> ProjectPage:
    """The person's own projects, or with `shared` the ones that others let them into."""
    roles = dict(
        db.execute(select(Member.project_id, Member.role).where(Member.user_id == user.id)).all()
    )
    mine = [
        Project.id.in_(roles) if shared else Project.owner_id == user.id,
        Project.deleted_at.is_(None),
    ]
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
        select(Project)
        .options(joinedload(Project.owner))
        .where(*match)
        .order_by(order, Project.id)
        .limit(limit)
        .offset(offset)
    ).all()
    count = select(func.count()).select_from(Project)
    return ProjectPage(
        items=[project_out(p, roles.get(p.id, "owner")) for p in rows],
        total=db.scalar(count.where(*match)) or 0,
        total_all=db.scalar(count.where(*mine)) or 0,
    )


@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, user: CurrentUser, db: Db) -> ProjectOut:
    one_more_project(db, user.id)
    project = Project(
        owner_id=user.id, name=body.name, category=body.category, scene=body.scene.model_dump()
    )
    db.add(project)
    db.commit()
    return project_out(project, "owner")


@router.get("/projects/{project_id}")
def get_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> ProjectOut:
    return project_out(*reach(db, user, project_id, "view"))


@router.patch("/projects/{project_id}")
def update_project(
    project_id: uuid.UUID, body: ProjectPatch, user: CurrentUser, db: Db
) -> ProjectOut:
    """Saves changes. A scene made from an older revision is refused with 409.

    The website then puts both changes together and sends the result."""
    project, role = reach(db, user, project_id, "edit", lock=True)
    if body.scene is not None:
        if body.revision != project.revision:
            raise HTTPException(409, "Somebody else changed this project at the same time.")
        scene = body.scene.model_dump(mode="json")
        if scene != project.scene:
            keep_version(db, project, body.replace)
            project.scene = scene
            project.revision += 1
    if body.name is not None:
        project.name = body.name
    if body.category is not None:
        project.category = body.category
    project.updated_at = datetime.now(UTC)
    db.commit()
    return project_out(project, role)


@router.get("/projects/{project_id}/budget")
def get_budget(project_id: uuid.UUID, user: CurrentUser, db: Db) -> BudgetPage:
    project, _ = reach(db, user, project_id, "edit")
    budget = Budget.model_validate(project.budget or {})
    return BudgetPage(budget=budget, revision=project.budget_revision)


@router.put("/projects/{project_id}/budget")
def save_budget(project_id: uuid.UUID, body: BudgetPage, user: CurrentUser, db: Db) -> BudgetPage:
    project, _ = reach(db, user, project_id, "edit", lock=True)
    if body.revision != project.budget_revision:
        raise HTTPException(409, "Somebody else changed the budget at the same time.")
    project.budget = body.budget.model_dump()
    project.budget_revision += 1
    db.commit()
    return BudgetPage(budget=body.budget, revision=project.budget_revision)


@router.post("/projects/{project_id}/copy", status_code=201)
def copy_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> ProjectOut:
    """A project of the person's own with the same design. Prices and pictures stay behind."""
    source, _ = reach(db, user, project_id, "view")
    return project_out(copy_for(db, user, source), "owner")


def copy_for(db: Db, user: User, source: Project) -> Project:
    one_more_project(db, user.id)
    copy = Project(
        owner_id=user.id,
        name=f"{source.name[:110]}, copy",
        category=source.category,
        scene=source.scene,
    )
    db.add(copy)
    db.commit()
    return copy


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> None:
    """Hides the project; it can be brought back with /restore."""
    reach(db, user, project_id, "own")[0].deleted_at = datetime.now(UTC)
    db.commit()


@router.post("/projects/{project_id}/restore")
def restore_project(project_id: uuid.UUID, user: CurrentUser, db: Db) -> ProjectOut:
    project, role = reach(db, user, project_id, "own", deleted=True)
    project.deleted_at = None
    db.commit()
    return project_out(project, role)


@router.post("/projects/{project_id}/designs", status_code=201)
def save_design(project_id: uuid.UUID, body: DesignIn, user: CurrentUser, db: Db) -> DesignOut:
    """Keeps a copy of the project's scene as it is now."""
    project, _ = reach(db, user, project_id, "edit")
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
        .options(contains_eager(Design.project))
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
