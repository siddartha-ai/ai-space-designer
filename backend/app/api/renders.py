import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select

from app.api.access import Need, reach
from app.api.deps import CurrentUser, Db
from app.models.tables import Project, Render, User
from app.schemas.render import EngineOut, RenderIn, RenderOut
from app.services import renders
from app.services.quota import room_left

router = APIRouter(tags=["renders"])
ACTIVE = ("waiting", "queued", "running")
MOST_ACTIVE, MOST_KEPT = 3, 100


async def raw(_: CurrentUser, request: Request) -> bytes:
    """The body as it is. The login comes first, so that strangers cannot fill the memory."""
    return await request.body()


Raw = Annotated[bytes, Depends(raw)]


def _find(db: Db, user: User, render_id: uuid.UUID, need: Need = "edit") -> Render:
    render = db.get(Render, render_id)
    if not render:
        raise HTTPException(404, "Picture not found.")
    reach(db, user, render.project_id, need)
    return render


@router.get("/renders/engine")
def engine(user: CurrentUser) -> EngineOut:
    """Whether this server can make pictures by itself."""
    return EngineOut(cycles=renders.available())


@router.post("/projects/{project_id}/renders", status_code=201)
def ask(project_id: uuid.UUID, body: RenderIn, user: CurrentUser, db: Db) -> RenderOut:
    """Starts a picture. Next, send the 3D file to /model.

    A picture that was made in the browser goes to /picture instead."""
    project, _ = reach(db, user, project_id, "edit")
    if body.engine == "cycles" and not renders.available():
        raise HTTPException(503, "This server has no render engine.")
    # counted for the owner, so that inviting people does not give more
    mine = (
        select(func.count())
        .select_from(Render)
        .join(Project)
        .where(Project.owner_id == project.owner_id)
    )
    if (db.scalar(mine.where(Render.status.in_(ACTIVE[1:]))) or 0) >= MOST_ACTIVE:
        raise HTTPException(429, f"{MOST_ACTIVE} pictures are already on their way. Wait for one.")
    if (db.scalar(mine.where(Render.project_id == project.id)) or 0) >= MOST_KEPT:
        raise HTTPException(409, f"A project keeps {MOST_KEPT} pictures. Remove some first.")
    room_left(db, project.owner_id)
    render = Render(
        project_id=project.id,
        name=body.name,
        engine=body.engine,
        quality=body.quality,
        width=body.size[0],
        height=body.size[1],
        setup=body.setup.model_dump(by_alias=True),
    )
    db.add(render)
    db.commit()
    return RenderOut.model_validate(render)


@router.put("/renders/{render_id}/model")
def send_model(render_id: uuid.UUID, data: Raw, user: CurrentUser, db: Db) -> RenderOut:
    render = _find(db, user, render_id)
    if render.status != "waiting" or render.engine != "cycles":
        raise HTTPException(409, "This picture has already started.")
    try:
        renders.check_model(data)
    except ValueError as e:
        db.delete(render)
        db.commit()
        raise HTTPException(422, str(e)) from e
    renders.model_path(render.id).write_bytes(data)
    render.status, render.touched_at = "queued", datetime.now(UTC)
    db.commit()
    renders.start()
    return RenderOut.model_validate(render)


@router.put("/renders/{render_id}/picture")
def send_picture(render_id: uuid.UUID, data: Raw, user: CurrentUser, db: Db) -> RenderOut:
    render = _find(db, user, render_id)
    if render.status != "waiting" or render.engine != "browser":
        raise HTTPException(409, "This picture has already been saved.")
    kind = renders.picture_kind(data)
    if not kind:
        raise HTTPException(422, "This is not a picture.")
    render.picture, render.picture_type = data, kind
    render.status, render.progress = "done", 1
    db.commit()
    return RenderOut.model_validate(render)


@router.get("/projects/{project_id}/renders")
def list_renders(project_id: uuid.UUID, user: CurrentUser, db: Db) -> list[RenderOut]:
    project, _ = reach(db, user, project_id, "view")
    rows = db.scalars(
        select(Render)
        .where(Render.project_id == project.id, Render.status.not_in(("waiting", "cancelled")))
        .order_by(Render.created_at.desc(), Render.id)
    ).all()
    return [RenderOut.model_validate(r) for r in rows]


@router.get("/renders/{render_id}")
def get_render(render_id: uuid.UUID, user: CurrentUser, db: Db) -> RenderOut:
    return RenderOut.model_validate(_find(db, user, render_id, "view"))


@router.get("/renders/{render_id}/picture", response_class=Response)
def get_picture(render_id: uuid.UUID, user: CurrentUser, db: Db) -> Response:
    render = _find(db, user, render_id, "view")
    if render.status != "done" or not render.picture:
        raise HTTPException(404, "This picture is not ready.")
    return Response(render.picture, media_type=render.picture_type)


@router.post("/renders/{render_id}/cancel")
def cancel(render_id: uuid.UUID, user: CurrentUser, db: Db) -> RenderOut:
    render = _find(db, user, render_id)
    if render.status in ACTIVE:
        render.status = "cancelled"
        db.commit()
        renders.model_path(render.id).unlink(missing_ok=True)
    return RenderOut.model_validate(render)


@router.delete("/renders/{render_id}", status_code=204)
def delete_render(render_id: uuid.UUID, user: CurrentUser, db: Db) -> None:
    render = _find(db, user, render_id)
    db.delete(render)
    db.commit()
    renders.model_path(render_id).unlink(missing_ok=True)
