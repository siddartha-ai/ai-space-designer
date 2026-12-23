"""Asks Claude what to change in a design, and lets only valid commands through."""

import json
import logging
import re
from functools import lru_cache
from pathlib import Path

import anthropic
from pydantic import ValidationError

from app.core.config import get_settings
from app.schemas.assistant import CATALOG, Answer, Ask

log = logging.getLogger("spaces")
HERE = Path(__file__).parent.parent / "assistant"
RETRIES = 2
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
def instructions() -> str:
    """The same for every request, so that it can be cached."""
    catalog = json.dumps(CATALOG, ensure_ascii=False, separators=(",", ":"))
    return f"{(HERE / 'instructions.md').read_text()}\n## The catalogue\n\n{catalog}"


def context(ask: Ask) -> str:
    """The design as the AI gets it. Very large ones hold the furniture of one room only."""
    scene = ask.scene.model_dump(mode="json", exclude_defaults=True, exclude={"version"})
    if len(ask.scene.objects) > MOST_OBJECTS:
        near = [o for o in scene["objects"] if o["room_id"] == ask.room]
        scene["objects"] = near[:MOST_OBJECTS]
        scene["note"] = "Only the furniture of the current room is listed."
    picked = ask.picked.model_dump(exclude_none=True) if ask.picked else None
    return json.dumps(
        {"design": scene, "room": ask.room, "picked": picked},
        ensure_ascii=False,
        separators=(",", ":"),
    )


def read(text: str, ask: Ask) -> tuple[Answer | None, str]:
    """The answer, or what is wrong with it."""
    found = re.search(r"\{.*\}", text, re.S)
    try:
        answer = Answer.model_validate_json(found[0] if found else text)
    except ValidationError as e:
        faults = [f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()[:12]]
        return None, "\n".join(faults)
    wrong = answer.check(ask.scene)
    return (None, "\n".join(wrong[:12])) if wrong else (answer, "")


def ask_ai(ask: Ask) -> Answer:
    settings = get_settings()
    messages: list = [
        {"role": "user" if t.by == "person" else "assistant", "content": t.text}
        for t in ask.history
    ]
    while messages and messages[0]["role"] == "assistant":
        messages.pop(0)
    messages.append({"role": "user", "content": f"{context(ask)}\n\nThe request: {ask.message}"})
    for _ in range(1 + RETRIES):
        try:
            r = client().beta.messages.create(
                model=settings.assistant_model,
                max_tokens=16000,
                system=[
                    {
                        "type": "text",
                        "text": instructions(),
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
        answer, wrong = read("".join(b.text for b in r.content if b.type == "text"), ask)
        if answer:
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
    raise AssistantError(
        502, "The AI's answer could not be used, so nothing was changed. Say it another way."
    )
