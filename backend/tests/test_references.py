import base64
import uuid
from io import BytesIO

import pytest
from PIL import Image
from test_assistant import ai  # noqa: F401

from app.core.config import get_settings

SEEN = {"text": "Veined white stone", "sample": "White marble", "sure": "sure"}
READING = {
    "space": "Bedroom",
    "style": "Warm modern",
    "style_sure": "likely",
    "palette": ["#c9a377"],
    "floor": SEEN,
    "furniture": [
        {"text": "A wide bed", "kind": "bed", "count": 1, "spot": "back", "sure": "sure"}
    ],
    "unclear": ["What is behind the curtain"],
}


def picture(size=(400, 300), kind="JPEG", mode="RGB", **more) -> bytes:
    out = BytesIO()
    Image.new(mode, size, "#c9a377").save(out, kind, **more)
    return out.getvalue()


@pytest.fixture
def ana(make_user, scene):
    client = make_user()
    body = {"name": "Room", "category": "room", "scene": scene}
    client.project = client.post("/api/projects", json=body).json()["id"]
    return client


def add(client, data=None, **query):
    url = f"/api/projects/{client.project}/references"
    return client.post(url, content=data or picture(), params=query)


@pytest.mark.parametrize(
    "kind,mode", [("JPEG", "RGB"), ("PNG", "RGBA"), ("PNG", "P"), ("WEBP", "RGB")]
)
def test_a_picture_is_kept_as_a_clean_copy(ana, kind, mode):
    r = add(ana, picture((3200, 2400), kind, mode), name="Lobby", subject="room")
    assert r.status_code == 201, r.text
    ref = r.json()
    assert (ref["name"], ref["width"], ref["height"], ref["reading"]) == ("Lobby", 1600, 1200, None)
    got = ana.get(f"/api/references/{ref['id']}/picture")
    assert got.headers["content-type"] == "image/webp"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert Image.open(BytesIO(got.content)).size == (1600, 1200)
    assert [x["id"] for x in ana.get(f"/api/projects/{ana.project}/references").json()] == [
        ref["id"]
    ]


def test_hidden_details_are_removed_and_photos_stand_upright(ana):
    exif = Image.Exif()
    exif[0x0112] = 6  # turned a quarter
    exif[0x010E] = "taken at a secret place"
    ref = add(ana, picture((400, 300), exif=exif)).json()
    assert (ref["width"], ref["height"]) == (300, 400)
    data = ana.get(f"/api/references/{ref['id']}/picture").content
    assert b"secret" not in data and not Image.open(BytesIO(data)).getexif()


@pytest.mark.parametrize(
    "data",
    [
        b"<svg xmlns='http://www.w3.org/2000/svg'/>",
        b"\xff\xd8\xff not really a jpeg",
        picture()[:300],
        picture(kind="GIF"),
        picture((20, 20)),
    ],
    ids=["svg", "fake", "cut off", "gif", "tiny"],
)
def test_other_files_are_refused(ana, data):
    r = add(ana, data)
    assert r.status_code == 422 and r.json()["detail"].startswith("This ")
    assert ana.get(f"/api/projects/{ana.project}/references").json() == []


def test_a_picture_with_far_too_many_pixels_is_refused(ana):
    out = BytesIO()
    Image.new("1", (12000, 9000)).save(out, "PNG")
    assert len(out.getvalue()) < 100_000
    assert add(ana, out.getvalue()).status_code == 422


def test_limits(ana, monkeypatch):
    monkeypatch.setattr("app.api.references.MOST_KEPT", 1)
    monkeypatch.setattr(get_settings(), "max_picture_bytes", 5000)
    assert add(ana, b"x" * 5001).status_code == 413
    assert add(ana, subject="secret").status_code == 422
    assert add(ana).status_code == 201
    assert add(ana).status_code == 409


def test_pictures_are_private_and_can_be_removed(ana, make_user):
    ref = add(ana).json()["id"]
    bea = make_user("bea@example.com")
    bea.project = ana.project
    assert add(bea).status_code == 404
    assert bea.get(f"/api/projects/{ana.project}/references").status_code == 404
    assert bea.get(f"/api/references/{ref}/picture").status_code == 404
    assert bea.post(f"/api/references/{ref}/reading").status_code == 404
    assert bea.delete(f"/api/references/{ref}").status_code == 404
    assert ana.delete(f"/api/references/{ref}").status_code == 204
    assert ana.get(f"/api/references/{ref}/picture").status_code == 404
    assert ana.delete(f"/api/references/{uuid.uuid4()}").status_code == 404


def test_the_ai_reads_a_picture_once_and_it_is_kept(ana, ai):  # noqa: F811
    ref = add(ana).json()["id"]
    ai.says(READING)
    r = ana.post(f"/api/references/{ref}/reading")
    assert r.status_code == 200, r.text
    assert r.json()["reading"]["floor"]["sample"] == "White marble"
    sent = ai.asked[0]["messages"][0]["content"]
    assert sent[0]["source"]["media_type"] == "image/webp"
    assert base64.b64decode(sent[0]["source"]["data"])[:4] == b"RIFF"
    assert "White marble" in ai.asked[0]["system"][0]["text"]
    kept = ana.get(f"/api/projects/{ana.project}/references").json()[0]
    assert kept["reading"]["furniture"][0]["sure"] == "sure"


def test_a_reading_with_things_we_do_not_have_is_sent_back(ana, ai):  # noqa: F811
    ref = add(ana).json()["id"]
    ai.says({**READING, "floor": {**SEEN, "sample": "Moon rock"}})
    ai.says({**READING, "floor": {**SEEN, "sample": "Red brick"}})
    ai.says(READING)
    assert ana.post(f"/api/references/{ref}/reading").status_code == 200
    assert "Moon rock" in ai.asked[1]["messages"][-1]["content"]
    assert "cannot be used on a floor" in ai.asked[2]["messages"][-1]["content"]


def test_a_picture_of_something_else(ana, ai):  # noqa: F811
    ref = add(ana).json()["id"]
    ai.says({"space": "Nothing", "unclear": ["It shows a cat"]})
    r = ana.post(f"/api/references/{ref}/reading")
    assert r.status_code == 422 and "No room" in r.json()["detail"]


def test_without_an_ai_pictures_are_kept_but_not_read(ana, monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    ref = add(ana).json()["id"]
    assert ana.post(f"/api/references/{ref}/reading").status_code == 503


PLAN = {
    "name": "Modern cafe",
    "category": "cafe",
    "units": "ft",
    "length": 12.192,
    "width": 9.144,
    "height": 3.2,
    "light": "golden",
    "reply": "A bright cafe.",
    "rooms": [
        {
            "name": "Cafe",
            "floor": {"sample": "White marble"},
            "windows": {"type": "full", "count": 4},
            "furniture": [{"kind": "counter", "count": 1}, {"kind": "cafeset", "count": 0}],
        }
    ],
}


def test_a_plan_from_a_description(ana, ai):  # noqa: F811
    ai.says({**PLAN, "length": 1000})
    ai.says(PLAN)
    r = ana.post("/api/assistant/plan", json={"message": "a 40 x 30 ft cafe", "units": "ft"})
    assert r.status_code == 200, r.text
    assert r.json()["rooms"][0]["furniture"][1] == {"kind": "cafeset", "count": 0}
    assert "a 40 x 30 ft cafe" in ai.asked[0]["messages"][0]["content"]
    assert "length" in ai.asked[1]["messages"][-1]["content"]


def test_a_plan_needs_a_person_and_an_ai(ana, make_user, monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    assert ana.post("/api/assistant/plan", json={"message": "a cafe"}).status_code == 503
    assert ana.post("/api/assistant/plan", json={"message": ""}).status_code == 422
    ana.cookies.clear()
    assert ana.post("/api/assistant/plan", json={"message": "a cafe"}).status_code == 401
