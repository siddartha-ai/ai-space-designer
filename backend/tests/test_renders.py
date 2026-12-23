import json
import struct
import sys
import time

import pytest

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models.tables import Render
from app.services import renders

JPEG = b"\xff\xd8\xff" + b"0" * 50
SETUP = {
    "camera": {"matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 3, 1], "fov": 50},
    "light": {"sun": None, "sky": 1, "sky_color": [1, 1, 1], "view": 1},
}
ASK = {"name": "Evening", "quality": "preview", "size": [640, 360], "setup": SETUP}


def glb(**doc):
    text = json.dumps({"asset": {"version": "2.0"}, "meshes": [{}], **doc}).encode()
    text += b" " * (-len(text) % 4)
    return struct.pack("<4sIIII", b"glTF", 2, 20 + len(text), len(text), 0x4E4F534A) + text


@pytest.fixture
def program(tmp_path, monkeypatch):
    """Stands in for Blender. Its text can be changed by a test."""
    path = tmp_path / "picture.py"
    path.write_text(
        "import json, sys\n"
        "job = json.load(open(sys.argv[1]))\n"
        "assert job['samples'] == 32 and job['size'] == [640, 360] and 'AgX' in job['look']\n"
        "assert open(job['glb'], 'rb').read(4) == b'glTF'\n"
        "print('progress 0.5', flush=True)\n"
        f"open(job['out'], 'wb').write({JPEG!r})\n"
    )
    monkeypatch.setattr(renders, "PROGRAM", path)
    monkeypatch.setattr(get_settings(), "render_python", sys.executable)
    monkeypatch.setattr(get_settings(), "render_dir", str(tmp_path / "queue"))
    yield path
    renders.stop()


@pytest.fixture
def project(make_user, scene):
    c = make_user()
    body = {"name": "Cafe", "category": "cafe", "scene": scene}
    return c, c.post("/api/projects", json=body).json()["id"]


def ask(c, pid, **change):
    r = c.post(f"/api/projects/{pid}/renders", json={**ASK, **change})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def wait(c, rid, *states):
    for _ in range(100):
        r = c.get(f"/api/renders/{rid}").json()
        if r["status"] in states:
            return r
        time.sleep(0.1)
    raise AssertionError(r)


def test_a_picture_is_made_and_kept(program, project, tmp_path):
    c, pid = project
    rid = ask(c, pid)
    assert c.get(f"/api/projects/{pid}/renders").json() == []  # nothing sent yet
    assert c.put(f"/api/renders/{rid}/model", content=glb()).json()["status"] == "queued"
    done = wait(c, rid, "done", "failed")
    assert (done["status"], done["progress"]) == ("done", 1)
    picture = c.get(f"/api/renders/{rid}/picture")
    assert picture.content == JPEG and picture.headers["content-type"] == "image/jpeg"
    assert [r["id"] for r in c.get(f"/api/projects/{pid}/renders").json()] == [rid]
    assert list((tmp_path / "queue").iterdir()) == []  # no files are left behind
    assert c.delete(f"/api/renders/{rid}").status_code == 204
    assert c.get(f"/api/renders/{rid}").status_code == 404


def test_a_failure_is_told(program, project):
    c, pid = project
    program.write_text("raise SystemExit('secret path')")
    rid = ask(c, pid)
    c.put(f"/api/renders/{rid}/model", content=glb())
    r = wait(c, rid, "done", "failed")
    assert r["status"] == "failed" and r["message"] == "The picture could not be made."


def test_a_picture_can_be_cancelled(program, project):
    c, pid = project
    program.write_text("import time\nprint('progress 0.2', flush=True)\ntime.sleep(60)")
    rid = ask(c, pid)
    c.put(f"/api/renders/{rid}/model", content=glb())
    wait(c, rid, "running")
    assert c.post(f"/api/renders/{rid}/cancel").json()["status"] == "cancelled"
    # the queue is free again for the next one
    program.write_text(
        f"import json,sys\nopen(json.load(open(sys.argv[1]))['out'],'wb').write({JPEG!r})"
    )
    second = ask(c, pid)
    c.put(f"/api/renders/{second}/model", content=glb())
    assert wait(c, second, "done", "failed")["status"] == "done"
    assert c.get(f"/api/renders/{rid}").json()["status"] == "cancelled"


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"not a model",
        glb()[:-4],
        glb(images=[{"uri": "/etc/passwd"}]),
        glb(buffers=[{"uri": "../x.bin", "byteLength": 4}]),
        glb(meshes=[]),
    ],
)
def test_other_files_are_refused(program, project, data):
    c, pid = project
    rid = ask(c, pid)
    assert c.put(f"/api/renders/{rid}/model", content=data).status_code == 422
    assert c.get(f"/api/renders/{rid}").status_code == 404


@pytest.mark.parametrize(
    "change",
    [{"size": [9000, 100]}, {"quality": "huge"}, {"setup": {**SETUP, "glb": "/etc/passwd"}}],
)
def test_bad_choices_are_refused(program, project, change):
    c, pid = project
    assert c.post(f"/api/projects/{pid}/renders", json={**ASK, **change}).status_code == 422


def test_without_an_engine_the_browser_still_can(project, monkeypatch):
    c, pid = project
    monkeypatch.setattr(get_settings(), "render_python", "")
    assert c.get("/api/renders/engine").json() == {"cycles": False}
    assert c.post(f"/api/projects/{pid}/renders", json=ASK).status_code == 503
    rid = ask(c, pid, engine="browser")
    assert c.put(f"/api/renders/{rid}/picture", content=b"<svg>").status_code == 422
    assert c.put(f"/api/renders/{rid}/picture", content=JPEG).json()["status"] == "done"
    assert c.put(f"/api/renders/{rid}/picture", content=JPEG).status_code == 409


def test_pictures_are_private(project, make_user):
    c, pid = project
    rid = ask(c, pid, engine="browser")
    c.put(f"/api/renders/{rid}/picture", content=JPEG)
    other = make_user("ben@example.com")
    assert other.get(f"/api/projects/{pid}/renders").status_code == 404
    assert other.post(f"/api/projects/{pid}/renders", json=ASK).status_code == 404
    for method, path in [
        ("get", ""),
        ("get", "/picture"),
        ("post", "/cancel"),
        ("delete", ""),
        ("put", "/model"),
        ("put", "/picture"),
    ]:
        assert getattr(other, method)(f"/api/renders/{rid}{path}").status_code == 404


def test_only_a_few_at_once(program, project):
    c, pid = project
    with SessionLocal() as db:
        for _ in range(3):
            db.add(
                Render(
                    project_id=pid,
                    name="x",
                    engine="cycles",
                    quality="high",
                    width=1,
                    height=1,
                    setup={},
                    status="running",
                )
            )
        db.commit()
    assert c.post(f"/api/projects/{pid}/renders", json=ASK).status_code == 429
