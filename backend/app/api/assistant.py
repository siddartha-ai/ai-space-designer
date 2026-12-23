import uuid

from fastapi import APIRouter, HTTPException

from app.api.access import reach
from app.api.deps import CurrentUser, Db
from app.core.config import get_settings
from app.core.security import DAY, SHORT, RateLimiter
from app.models.tables import User
from app.schemas.assistant import Advise, Answer, Ask, AssistantOut, Tips
from app.schemas.looks import Brief, Plan
from app.services import assistant

router = APIRouter(tags=["assistant"])


def allow(db: Db, user: User) -> None:
    """Refuses when there is no AI, or when too much was asked: every answer costs money.

    Lets go of the database, because an answer can take a while."""
    key, s = str(user.id), get_settings()
    if not assistant.available():
        raise HTTPException(503, "This server has no AI.")
    if not RateLimiter("ask", s.assistant_per_ten_minutes, 2 * SHORT).take(db, key):
        raise HTTPException(429, "That is a lot of requests. Try again in a few minutes.")
    if not RateLimiter("ask in a day", s.assistant_per_day, DAY).take(db, key):
        raise HTTPException(429, "That was a lot for one day. Try again tomorrow.")
    if not RateLimiter("everybody in a day", s.assistant_per_day_all, DAY).take(db, "all"):
        raise HTTPException(503, "The AI has done all it can for today. Try again tomorrow.")
    db.close()


@router.get("/assistant")
def status(user: CurrentUser) -> AssistantOut:
    """Whether this server has an AI. Without one the website reads simple requests by itself."""
    return AssistantOut(ai=assistant.available())


@router.post("/projects/{project_id}/assistant", response_model_exclude_none=True)
def ask(project_id: uuid.UUID, body: Ask, user: CurrentUser, db: Db) -> Answer:
    """Turns a request into checked commands. It changes nothing: the editor carries them out."""
    reach(db, user, project_id, "edit")
    allow(db, user)
    try:
        return assistant.ask_ai(body)
    except assistant.AssistantError as e:
        raise HTTPException(e.status, e.message) from e


@router.post("/projects/{project_id}/assistant/tips", response_model_exclude_none=True)
def tips(project_id: uuid.UUID, body: Advise, user: CurrentUser, db: Db) -> Tips:
    """Suggestions for one room. It changes nothing: the person accepts them one by one."""
    reach(db, user, project_id, "edit")
    if all(r.id != body.room for r in body.scene.rooms):
        raise HTTPException(422, "There is no such room.")
    allow(db, user)
    try:
        return assistant.advise(body)
    except assistant.AssistantError as e:
        raise HTTPException(e.status, e.message) from e


@router.post("/assistant/plan", response_model_exclude_none=True)
def plan(body: Brief, user: CurrentUser, db: Db) -> Plan:
    """Turns a description of a space into a plan. The website builds it, and nothing is saved."""
    allow(db, user)
    try:
        return assistant.design(body)
    except assistant.AssistantError as e:
        raise HTTPException(e.status, e.message) from e
