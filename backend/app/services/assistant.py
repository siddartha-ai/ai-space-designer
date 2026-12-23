"""Asks Claude: what to change in a design, what is in a picture, and for a plan of a whole space.
Only answers that fit our own strict models get through."""

import json
import logging
import re
from base64 import b64encode
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from threading import BoundedSemaphore
from typing import TypeVar

import anthropic
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.schemas.assistant import CATALOG, Advise, Answer, Ask, Tips
from app.schemas.looks import Brief, Plan, Reading

log = logging.getLogger("spaces")
HERE = Path(__file__).parent.parent / "assistant"
RETRIES = 2
# Answers take long. More at once would leave no threads for everybody else.
_lines = BoundedSemaphore(10)
T = TypeVar("T", bound=BaseModel)
MOST_OBJECTS = 400


class AssistantError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


def available() -> bool:
    return bool(get_settings().anthropic_api_key)


@lru_cache
def client() -> anthropic.Anthropic:
    s = get_settings()
    return anthropic.Anthropic(
        api_key=s.anthropic_api_key,
        base_url=s.anthropic_base_url or None,
        timeout=120,
        max_retries=1,
    )


@lru_cache
def instructions(*names: str) -> str:
    """The same for every request, so that it can be cached."""
    text = "\n".join((HERE / name).read_text() for name in names)
    catalog = json.dumps(CATALOG, ensure_ascii=False, separators=(",", ":"))
    return f"{text}\n## The catalogue\n\n{catalog}"


def context(ask: Ask | Advise) -> str:
    """The design as the AI gets it. Very large ones hold the furniture of one room only."""
    scene = ask.scene.model_dump(mode="json", exclude_defaults=True, exclude={"version"})
    if len(ask.scene.objects) > MOST_OBJECTS:
        near = [o for o in scene["objects"] if o["room_id"] == ask.room]
        scene["objects"] = near[:MOST_OBJECTS]
        scene["note"] = "Only the furniture of the current room is listed."
    picked = None
    if isinstance(ask, Ask) and ask.picked:
        picked = ask.picked.model_dump(exclude_none=True)
    return json.dumps(
        {"design": scene, "room": ask.room, "picked": picked},
        ensure_ascii=False,
        separators=(",", ":"),
    )


def read(kind: type[T], text: str) -> tuple[T | None, str]:
    """The answer, or what is wrong with it."""
    found = re.search(r"\{.*\}", text, re.S)
    try:
        return kind.model_validate_json(found[0] if found else text), ""
    except ValidationError as e:
        faults = [f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()[:12]]
        return None, "\n".join(faults)


def ask_ai(ask: Ask) -> Answer:
    """Changes to a design, from a message in the chat."""
    messages: list = [
        {"role": "user" if t.by == "person" else "assistant", "content": t.text}
        for t in ask.history
    ]
    while messages and messages[0]["role"] == "assistant":
        messages.pop(0)
    messages.append({"role": "user", "content": f"{context(ask)}\n\nThe request: {ask.message}"})

    def fits(answer: Answer) -> str:
        return "\n".join(answer.check(ask.scene)[:12])

    return converse(("instructions.md",), messages, Answer, fits)


def advise(ask: Advise) -> Tips:
    """Suggestions for one room, each with its own changes."""
    known = "\n".join(f"- {t}" for t in ask.known) or "- nothing"
    words = f"{context(ask)}\n\nThe person has seen these already:\n{known}"

    def fits(tips: Tips) -> str:
        return "\n".join(tips.check(ask.scene)[:12])

    messages = [{"role": "user", "content": words}]
    return converse(("instructions.md", "advice.md"), messages, Tips, fits)


def look_at(picture: bytes, subject: str) -> Reading:
    """What is in a reference picture."""
    source = {"type": "base64", "media_type": "image/webp", "data": b64encode(picture).decode()}
    words = f"The person says that this picture is about: {subject}."
    content = [{"type": "image", "source": source}, {"type": "text", "text": words}]
    reading = converse(("look.md",), [{"role": "user", "content": content}], Reading)
    if reading.is_empty():
        raise AssistantError(422, "No room, furniture or material was found in this picture.")
    return reading


def design(brief: Brief) -> Plan:
    """A plan for a whole space, from a description."""
    words = f"They usually measure in {brief.units}.\n\nThe description: {brief.message}"
    return converse(("design.md",), [{"role": "user", "content": words}], Plan)


def converse(
    guide: tuple[str, ...],
    messages: list,
    kind: type[T],
    fits: Callable[[T], str] = lambda _: "",
) -> T:
    """Asks Claude for one JSON object, and asks again when it does not hold up."""
    if not _lines.acquire(blocking=False):
        raise AssistantError(503, "The AI is busy. Try again in a minute.")
    try:
        return _converse(guide, messages, kind, fits)
    finally:
        _lines.release()


def _converse(guide: tuple[str, ...], messages: list, kind: type[T], fits: Callable[[T], str]) -> T:
    for _ in range(1 + RETRIES):
        try:
            r = client().beta.messages.create(
                model=get_settings().assistant_model,
                max_tokens=16000,
                system=[
                    {
                        "type": "text",
                        "text": instructions(*guide),
                        "cache_control": {"type": "ephemeral"},
                    }
                ],
                output_config={"effort": "medium"},
                # a request that one model declines by mistake is tried on another
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                messages=messages,
            )
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as e:
            log.error("The AI key was refused: %s", e.message)
            raise AssistantError(503, "The AI key of this server does not work.") from e
        except anthropic.RateLimitError as e:
            raise AssistantError(503, "The AI is busy. Try again in a minute.") from e
        except anthropic.APIStatusError as e:
            log.error("The AI answered %s: %s", e.status_code, e.message)
            raise AssistantError(502, "The AI could not answer. Try again in a moment.") from e
        except anthropic.APIConnectionError as e:
            raise AssistantError(502, "The AI cannot be reached. Try again in a moment.") from e
        if r.stop_reason == "refusal":
            raise AssistantError(422, "The AI did not want to answer that. Ask it another way.")
        if r.stop_reason == "max_tokens":
            raise AssistantError(422, "That is too much at once. Ask for a smaller change.")
        answer, wrong = read(kind, "".join(b.text for b in r.content if b.type == "text"))
        if answer:
            wrong = fits(answer)
            if not wrong:
                return answer
        log.info("An AI answer was refused: %s", wrong)
        messages += [
            {"role": "assistant", "content": r.content},
            {
                "role": "user",
                "content": "The program refused that answer:\n"
                f"{wrong}\nSend the whole JSON object again with this put right.",
            },
        ]
    raise AssistantError(502, "The AI's answer could not be used, so nothing was changed.")
