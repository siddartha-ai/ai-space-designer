import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from pydantic import ValidationError

from app.core.config import get_settings
from app.schemas.assistant import CATALOG, Answer
from app.schemas.scene import Scene
from app.services import assistant

FLOOR = {"op": "finish", "rooms": ["r1"], "part": "floor", "sample": "White marble"}


class FakeAI:
    """Stands in for Claude on this computer, so that the real client library is tested too."""

    def __init__(self) -> None:
        self.asked: list[dict] = []
        self.headers: list[dict] = []
        self.answers: list[tuple[int, dict]] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                size = int(self.headers["content-length"])
                fake.asked.append(json.loads(self.rfile.read(size)))
                fake.headers.append({k.lower(): v for k, v in self.headers.items()})
                status, body = fake.answers.pop(0)
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *_: object) -> None:
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def says(self, content: object, stop: str = "end_turn") -> None:
        text = content if isinstance(content, str) else json.dumps(content)
        message = {
            "id": "msg_1",
            "type": "message",
            "role": "assistant",
            "model": "claude-opus-5-6",
            "content": [{"type": "text", "text": text}],
            "stop_reason": stop,
            "stop_sequence": None,
            "usage": {"input_tokens": 1, "output_tokens": 1},
        }
        self.answers.append((200, message))

    def fails(self, status: int, kind: str) -> None:
        error = {"type": "error", "error": {"type": kind, "message": "secret detail"}}
        self.answers.append((status, error))


@pytest.fixture
def ai(monkeypatch):
    fake = FakeAI()
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    host, port = fake.server.server_address
    monkeypatch.setattr(get_settings(), "anthropic_base_url", f"http://{host}:{port}")
    assistant.client.cache_clear()
    yield fake
    fake.server.shutdown()
    assistant.client.cache_clear()


@pytest.fixture
def ask(make_user, scene):
    user = make_user()
    body = {"name": "Cafe", "category": "cafe", "scene": scene}
    url = f"/api/projects/{user.post('/api/projects', json=body).json()['id']}/assistant"

    def send(message="Marble floor", **more):
        return user.post(url, json={"message": message, "scene": scene, "room": "r1", **more})

    send.url, send.user = url, user
    return send


def test_a_request_becomes_checked_commands(ai, ask):
    ai.says({"reply": "The floor is marble now.", "question": None, "commands": [FLOOR]})
    history = [
        {"by": "assistant", "text": "Hello"},
        {"by": "person", "text": "Hi"},
        {"by": "assistant", "text": "What would you like?"},
    ]
    r = ask(history=history, picked={"type": "wall", "id": "r1", "wall": 2})
    assert r.status_code == 200, r.text
    assert r.json()["commands"] == [FLOOR]
    sent = ai.asked[0]
    assert sent["model"] == "claude-opus-5-6" and sent["fallbacks"] == "default"
    assert "test-key" in ai.headers[0].get("authorization", "") + ai.headers[0].get("x-api-key", "")
    assert [m["role"] for m in sent["messages"]] == ["user", "assistant", "user"]
    last = sent["messages"][-1]["content"]
    assert "Marble floor" in last and '"wall":2' in last
    # the AI learns about the design, not about the person
    assert "ana@example.com" not in json.dumps(sent) and "Ana" not in last
    assert "White marble" in sent["system"][0]["text"]


def test_wrong_answers_are_sent_back_and_never_reach_the_editor(ai, ask):
    ai.says({"reply": "Done", "commands": [{**FLOOR, "rooms": ["r9"]}]})
    ai.says("I would love to help! " + json.dumps({"reply": "Done", "commands": [FLOOR]}))
    r = ask()
    assert r.status_code == 200 and r.json()["commands"] == [FLOOR]
    assert "r9" in ai.asked[1]["messages"][-1]["content"]

    for _ in range(3):
        ai.says({"reply": "Done", "commands": [{"op": "run", "code": "import os"}]})
    r = ask()
    assert r.status_code == 502 and "nothing was changed" in r.json()["detail"]


def test_ai_trouble_is_said_plainly(ai, ask):
    ai.fails(401, "authentication_error")
    r = ask()
    assert r.status_code == 503 and "secret" not in r.text
    ai.fails(400, "invalid_request_error")
    r = ask()
    assert r.status_code == 502 and "secret" not in r.text
    ai.says("", stop="refusal")
    assert ask().status_code == 422


def test_who_may_ask(ai, ask, make_user, scene):
    stranger = make_user("bo@example.com")
    body = {"message": "Hi", "scene": scene}
    assert stranger.post(ask.url, json=body).status_code == 404
    stranger.cookies.clear()
    assert stranger.post(ask.url, json=body).status_code == 401
    assert ask(message="").status_code == 422
    assert ask(message="x" * 2001).status_code == 422
    assert ai.asked == []
    for _ in range(get_settings().assistant_per_ten_minutes):
        ai.says({"reply": "Hello"})
        assert ask().status_code == 200
    assert ask().status_code == 429


def test_without_a_key(make_user, ask, monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    assert ask().status_code == 503
    assert make_user("bo@example.com").get("/api/assistant").json() == {"ai": False}


@pytest.mark.parametrize(
    "command",
    [
        {"op": "finish", "rooms": ["r1"], "part": "floor"},
        {**FLOOR, "sample": "Blue stripes"},
        {**FLOOR, "sample": "Lava"},
        {**FLOOR, "part": "wall"},
        {**FLOOR, "color": "red"},
        {**FLOOR, "sql": "DROP TABLE users"},
        {"op": "add", "kind": "dragon", "room": "r1"},
        {"op": "add", "kind": "plant", "room": "r1", "count": 500},
        {"op": "add", "kind": "plant", "room": "r1", "x": 1},
        {"op": "add", "kind": "leathersofa", "room": "r1", "color": "#ffffff"},
        {"op": "remove", "objects": []},
        {"op": "light", "preset": "disco"},
        {"op": "light", "sun": float("nan")},
        {"op": "resize", "room": "r1", "height": 90},
        {"op": "move", "object": "o1", "room": "r1"},
    ],
)
def test_commands_that_are_not_allowed(command):
    with pytest.raises(ValidationError):
        Answer.model_validate({"reply": "x", "commands": [command]})


def test_commands_that_do_not_fit_the_design(scene):
    design = Scene.model_validate(scene)

    def faults(command):
        return Answer.model_validate({"reply": "x", "commands": [command]}).check(design)

    assert faults(FLOOR) == []
    assert faults({"op": "change", "objects": ["o1"], "color": "#336699"}) == []
    assert faults({"op": "resize", "room": "r1", "length": 6}) == []
    assert faults({"op": "remove", "objects": ["o9"]})
    assert faults({**FLOOR, "part": "wall", "wall": 7, "sample": "Navy"})
    assert faults({"op": "change", "objects": ["o1"], "lamp_on": True})
    design.objects[0].locked = True
    assert "locked" in faults({"op": "remove", "objects": ["o1"]})[0]


def test_the_catalogue_covers_the_instructions():
    assert len(CATALOG["furniture"]) > 90 and len(CATALOG["finishes"]) > 60
    assert "## The catalogue" in assistant.instructions("instructions.md")


def test_tips_are_checked_one_by_one(ai, ask, make_user, scene):
    url = ask.url + "/tips"
    tip = {
        "subject": "material",
        "title": "Lay marble",
        "why": "It is bright.",
        "commands": [FLOOR],
    }
    lost = {**tip, "commands": [{"op": "remove", "objects": ["nobody"]}]}
    ai.says({"tips": [tip, lost]})
    ai.says({"tips": [tip]})
    body = {"scene": scene, "room": "r1", "known": ["Add a plant"]}
    r = ask.user.post(url, json=body)
    assert r.status_code == 200, r.text
    assert r.json() == {"tips": [tip]}
    first, second = ai.asked
    assert "Add a plant" in first["messages"][0]["content"]
    assert "This time: suggestions" in first["system"][0]["text"]
    assert "White marble" in first["system"][0]["text"]
    assert "tips.1.commands.0" in second["messages"][-1]["content"]

    # a tip without a change is no tip, and somebody else's project stays closed
    for _ in range(3):
        ai.says({"tips": [{**tip, "commands": []}]})
    assert ask.user.post(url, json=body).status_code == 502
    assert make_user("bo@example.com").post(url, json=body).status_code == 404
    assert ask.user.post(url, json={**body, "room": "r9"}).status_code == 422
