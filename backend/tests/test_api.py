import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.deps import COOKIE
from app.core.db import SessionLocal, engine
from app.main import app
from app.models.tables import Base, LoginSession, Project, User


def new(client, scene, name="Corner cafe", category="cafe"):
    r = client.post("/api/projects", json={"name": name, "category": category, "scene": scene})
    assert r.status_code == 201, r.text
    return r.json()


def names(client, **params):
    return [p["name"] for p in client.get("/api/projects", params=params).json()["items"]]


def test_health():
    assert TestClient(app).get("/api/health").json()["database"] == "up"


def test_migration_matches_models():
    with engine.connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []


def test_register_login_logout(make_user):
    c = make_user("Ana@Example.com")
    assert c.get("/api/auth/me").json()["email"] == "ana@example.com"
    token = c.cookies[COOKIE]
    assert c.post("/api/auth/logout").status_code == 204
    # The session is gone on the server too, not only the cookie
    assert TestClient(app, cookies={COOKIE: token}).get("/api/auth/me").status_code == 401
    ok = {"email": "ANA@example.com", "password": "correct horse"}
    assert c.post("/api/auth/login", json=ok).status_code == 200
    assert c.get("/api/auth/me").status_code == 200


def test_secrets_are_hashed(make_user):
    c = make_user()
    with SessionLocal() as db:
        assert db.scalar(select(User.password_hash)).startswith("$argon2id$")
        assert db.scalar(select(LoginSession.token_hash)) != c.cookies[COOKIE]


def test_register_errors(make_user):
    c = make_user()
    body = {"name": "B", "email": "ana@example.com", "password": "another secret"}
    assert c.post("/api/auth/register", json=body).status_code == 409
    r = c.post("/api/auth/register", json={**body, "email": "x@example.com", "password": "shorty"})
    assert r.status_code == 422 and "password" in r.json()["fields"] and "shorty" not in r.text


def test_login_is_limited(make_user):
    make_user()
    c = TestClient(app)
    bad = {"email": "ana@example.com", "password": "nope"}
    assert [c.post("/api/auth/login", json=bad).status_code for _ in range(9)] == [401] * 8 + [429]


def test_other_sites_are_refused(make_user, scene):
    c = make_user()
    body = {"name": "x", "category": "room", "scene": scene}
    r = c.post("/api/projects", json=body, headers={"origin": "https://evil.example"})
    assert r.status_code == 403
    r = c.post("/api/projects", json=body, headers={"origin": "http://localhost:5173"})
    assert r.status_code == 201


@pytest.mark.parametrize(
    "method,path",
    [("get", "/api/projects"), ("get", "/api/designs"), ("get", "/api/auth/me")],
)
def test_login_needed(method, path):
    assert getattr(TestClient(app), method)(path).status_code == 401


def test_project_life(make_user, scene):
    c = make_user()
    p = new(c, scene)
    url = f"/api/projects/{p['id']}"
    assert c.get(url).json()["scene"]["objects"][0]["kind"] == "sofa"
    assert c.patch(url, json={"name": "  Harbour cafe "}).json()["name"] == "Harbour cafe"
    assert c.patch(url, json={"name": "   "}).status_code == 422
    scene["rooms"][0]["floor"] = {"material": "marble", "color": "#f1efec", "tile_cm": 60}
    assert c.patch(url, json={"scene": scene, "revision": 1}).status_code == 200
    assert c.get(url).json()["scene"]["rooms"][0]["floor"]["material"] == "marble"
    assert c.delete(url).status_code == 204
    assert c.get(url).status_code == 404 and names(c) == []
    assert c.post(url + "/restore").status_code == 200 and names(c) == ["Harbour cafe"]


def test_search_filter_sort_pages(make_user, scene):
    c = make_user()
    new(c, scene, "Beach house", "home")
    new(c, scene, "50% off cafe", "cafe")
    first = new(c, scene, "Attic", "room")
    new(c, scene, "Hotel Beach", "hotel")
    assert names(c, q="beach") == ["Hotel Beach", "Beach house"]
    assert names(c, q="50%") == ["50% off cafe"] and names(c, q="%") == ["50% off cafe"]
    assert names(c, category="home") == ["Beach house"]
    assert (
        names(c, sort="name")[0] == "50% off cafe" and names(c, sort="oldest")[0] == "Beach house"
    )
    c.patch(f"/api/projects/{first['id']}", json={"name": "Attic room"})
    assert names(c)[0] == "Attic room"
    page = c.get("/api/projects", params={"q": "beach", "limit": 1, "offset": 1}).json()
    assert (len(page["items"]), page["total"], page["total_all"]) == (1, 2, 4)


def test_people_cannot_reach_each_others_work(make_user, scene):
    a, b = make_user(), make_user("bo@example.com")
    p = new(a, scene)
    d = a.post(f"/api/projects/{p['id']}/designs", json={"name": "v1"}).json()
    url = f"/api/projects/{p['id']}"
    assert names(b) == [] and b.get("/api/designs").json()["items"] == []
    assert b.get(url).status_code == 404
    assert b.patch(url, json={"name": "mine"}).status_code == 404
    assert b.delete(url).status_code == 404
    assert b.post(url + "/designs", json={"name": "x"}).status_code == 404
    assert b.delete(f"/api/designs/{d['id']}").status_code == 404
    a.delete(url)
    assert b.post(url + "/restore").status_code == 404


def test_saved_design_keeps_its_scene(make_user, scene):
    c = make_user()
    p = new(c, scene)
    url = f"/api/projects/{p['id']}"
    d = c.post(url + "/designs", json={"name": "Wood floor"}).json()
    scene["rooms"][0]["floor"]["material"] = "marble"
    c.patch(url, json={"scene": scene, "revision": 1})
    saved = c.get("/api/designs", params={"q": "corner"}).json()["items"][0]
    assert saved["scene"]["rooms"][0]["floor"]["material"] == "wood"
    assert saved["project_name"] == "Corner cafe"
    assert c.delete(f"/api/designs/{d['id']}").status_code == 204
    assert c.get("/api/designs").json()["total_all"] == 0


@pytest.mark.parametrize(
    "change",
    [
        lambda s: s["levels"].clear(),
        lambda s: s["rooms"][0].update(level=1),
        lambda s: s["rooms"][0].update(height=1),
        lambda s: s["rooms"][0]["points"].reverse(),
        lambda s: s["rooms"][0].update(points=[[0, 0], [4, 0], [4, 4], [1, -1], [-3, 4]]),
        lambda s: s["rooms"][0]["floor"].update(color="red"),
        lambda s: s["rooms"].append(s["rooms"][0]),
        lambda s: s["objects"][0].update(room_id="missing"),
        lambda s: s["objects"][0].update(script="<script>"),
        lambda s: s["openings"][0].update(host="missing"),
        lambda s: s["openings"][0].update(wall=4),
        lambda s: s["openings"][0].update(offset=3.9),
        lambda s: s["openings"][0].update(sill=1),
        lambda s: s["openings"][1].update(offset=1.8),
        lambda s: s["stairs"][0].update(rotation=45),
        lambda s: s.update(version=3),
        lambda s: s.update(version=1),
    ],
)
def test_bad_scenes_are_refused(make_user, scene, change):
    change(scene)
    r = make_user().post("/api/projects", json={"name": "x", "category": "room", "scene": scene})
    assert r.status_code == 422, r.text


def test_phase_1_projects_still_open(make_user, old_scene):
    """Written straight to the database, the way phase 1 stored it."""
    c = make_user()
    with SessionLocal() as db:
        owner = db.scalar(select(User.id))
        db.add(Project(owner_id=owner, name="Old", category="room", scene=old_scene))
        db.commit()
    p = c.get("/api/projects").json()["items"][0]
    room = p["scene"]["rooms"][0]
    assert p["scene"]["version"] == 2 and room["height"] == 2.8
    assert room["points"] == [[-2.5, -2], [2.5, -2], [2.5, 2], [-2.5, 2]]
    assert [o["kind"] for o in p["scene"]["openings"]] == ["window", "door"]
    assert p["scene"]["objects"][0]["kind"] == "sofa"
    r = c.patch(
        f"/api/projects/{p['id']}", json={"scene": p["scene"], "revision": 1, "category": "home"}
    )
    assert r.status_code == 200 and r.json()["category"] == "home"


def test_open_one_saved_design(make_user, scene):
    a, b = make_user(), make_user("bo@example.com")
    p = new(a, scene)
    d = a.post(f"/api/projects/{p['id']}/designs", json={"name": "v1"}).json()
    assert a.get(f"/api/designs/{d['id']}").json()["scene"] == p["scene"]
    assert b.get(f"/api/designs/{d['id']}").status_code == 404


def test_trim_and_styles_are_kept(make_user, scene):
    c = make_user()
    surface = {
        "material": "oakpanel",
        "color": "#a07d58",
        "tile_cm": 0,
        "rough": 0.2,
        "polish": 0.5,
        "scale": 1.5,
    }
    scene["rooms"][0] |= {
        "own_walls": {"0": surface},
        "trim": {
            "skirting": {"height": 0.5, "color": "#40589a"},
            "beam": {"height": 0.6, "depth": 0.1, "color": "#40589a"},
            "cove": True,
            "downlights": True,
        },
    }
    scene["openings"][0] |= {"style": "glass", "frame": "#1c1b1b", "bar": None}
    scene["objects"][0] |= {"scale": [1, 1.2, 1], "locked": True}
    kept = new(c, scene)["scene"]
    assert kept["rooms"][0]["trim"] == scene["rooms"][0]["trim"]
    assert kept["rooms"][0]["own_walls"] == {"0": surface}
    assert kept["openings"][0]["style"] == "glass"
    assert kept["objects"][0]["scale"] == [1, 1.2, 1] and kept["objects"][0]["locked"]
    scene["rooms"][0]["own_walls"] = {"9": surface}
    body = {"name": "x", "category": "room", "scene": scene}
    assert c.post("/api/projects", json=body).status_code == 422


def test_lamps_and_light_are_kept(make_user, scene):
    c = make_user()
    lamp = {"on": True, "level": 1.5, "kelvin": 4000}
    light = {"preset": "golden", "sun": 0.5, "ambient": 1.2, "turn": 90, "height": 20}
    scene["objects"][0] |= {"kind": "ledstrip", "lamp": lamp, "rough": 0.3, "polish": 0.4}
    scene["lighting"] = light
    kept = new(c, scene)["scene"]
    assert kept["lighting"] == light
    assert kept["objects"][0]["lamp"] == lamp
    assert (kept["objects"][0]["rough"], kept["objects"][0]["polish"]) == (0.3, 0.4)
    # designs from before lamps could be set still open, with the usual light
    scene["lighting"] = {"preset": "evening"}
    del scene["objects"][0]["lamp"]
    old = new(c, scene)["scene"]
    assert old["objects"][0]["lamp"] is None and old["lighting"]["sun"] == 1
    for bad in ({"preset": "noon"}, {"sun": 9}, {"height": 0}):
        body = {"name": "x", "category": "room", "scene": scene | {"lighting": bad}}
        assert c.post("/api/projects", json=body).status_code == 422
