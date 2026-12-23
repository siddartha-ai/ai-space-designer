import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import func, select

from app.api.access import Need, reach
from app.api.assistant import allow
from app.api.deps import CurrentUser, Db
from app.api.renders import Raw
from app.models.tables import Reference, User
from app.schemas.looks import ReferenceOut, Subject
from app.services import assistant, pictures
from app.services.quota import room_left

router = APIRouter(tags=["references"])
MOST_KEPT = 40


def _find(db: Db, user: User, reference_id: uuid.UUID, need: Need = "edit") -> Reference:
    reference = db.get(Reference, reference_id)
    if not reference:
        raise HTTPException(404, "Picture not found.")
    reach(db, user, reference.project_id, need)
    return reference


@router.get("/projects/{project_id}/references")
def list_references(project_id: uuid.UUID, user: CurrentUser, db: Db) -> list[ReferenceOut]:
    project, _ = reach(db, user, project_id, "view")
    rows = db.scalars(
        select(Reference)
        .where(Reference.project_id == project.id)
        .order_by(Reference.created_at.desc(), Reference.id)
    )
    return [ReferenceOut.model_validate(r) for r in rows]


@router.post("/projects/{project_id}/references", status_code=201)
def add_reference(
    project_id: uuid.UUID,
    data: Raw,
    user: CurrentUser,
    db: Db,
    name: Annotated[str, Query(min_length=1, max_length=120)] = "Picture",
    subject: Subject = "room",
) -> ReferenceOut:
    """Adds a picture. The body is the file itself: JPEG, PNG or WebP."""
    project, _ = reach(db, user, project_id, "edit")
    kept = select(func.count()).select_from(Reference).where(Reference.project_id == project.id)
    if (db.scalar(kept) or 0) >= MOST_KEPT:
        raise HTTPException(409, f"A project keeps {MOST_KEPT} pictures. Remove some first.")
    room_left(db, project.owner_id)
    try:
        picture, width, height = pictures.take_in(data)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    reference = Reference(
        project_id=project.id,
        name=name,
        subject=subject,
        picture=picture,
        width=width,
        height=height,
    )
    db.add(reference)
    db.commit()
    return ReferenceOut.model_validate(reference)


@router.get("/references/{reference_id}/picture", response_class=Response)
def get_picture(reference_id: uuid.UUID, user: CurrentUser, db: Db) -> Response:
    return Response(_find(db, user, reference_id, "view").picture, media_type="image/webp")


@router.delete("/references/{reference_id}", status_code=204)
def delete_reference(reference_id: uuid.UUID, user: CurrentUser, db: Db) -> None:
    db.delete(_find(db, user, reference_id))
    db.commit()


@router.post("/references/{reference_id}/reading")
def read_reference(reference_id: uuid.UUID, user: CurrentUser, db: Db) -> ReferenceOut:
    """Lets the AI look at the picture. What it saw is kept, so it is asked only once."""
    reference = _find(db, user, reference_id)
    picture, subject = reference.picture, reference.subject
    allow(db, user)
    try:
        reading = assistant.look_at(picture, subject)
    except assistant.AssistantError as e:
        raise HTTPException(e.status, e.message) from e
    reference = _find(db, user, reference_id)
    reference.reading = reading.model_dump(mode="json")
    db.commit()
    return ReferenceOut.model_validate(reference)
