import uuid

from fastapi import APIRouter, HTTPException

from app.api.deps import CurrentUser, Db
from app.api.projects import own_project
from app.core.security import assistant_limiter
from app.schemas.assistant import Answer, Ask, AssistantOut
from app.services import assistant

router = APIRouter(tags=["assistant"])


@router.get("/assistant")
def status(user: CurrentUser) -> AssistantOut:
    """Whether this server has an AI. Without one the website reads simple requests by itself."""
    return AssistantOut(ai=assistant.available())


@router.post("/projects/{project_id}/assistant", response_model_exclude_none=True)
def ask(project_id: uuid.UUID, body: Ask, user: CurrentUser, db: Db) -> Answer:
    """Turns a request into checked commands. It changes nothing: the editor carries them out."""
    own_project(db, user, project_id)
    key = str(user.id)
    db.close()  # an answer can take a while, and needs no database
    if not assistant.available():
        raise HTTPException(503, "This server has no AI.")
    if assistant_limiter.blocked(key):
        raise HTTPException(429, "That is a lot of requests. Try again in a few minutes.")
    assistant_limiter.hit(key)
    try:
        return assistant.ask_ai(body)
    except assistant.AssistantError as e:
        raise HTTPException(e.status, e.message) from e
