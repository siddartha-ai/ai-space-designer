import copy
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.api import projects as projects_api
from app.main import app
from tests.test_renders import SETUP


@pytest.fixture
def ana(make_user, scene):
    c = make_user()
    c.project = c.post(
        "/api/projects", json={"name": "Cafe", "category": "cafe", "scene": scene}
    ).json()
    c.url = f"/api/projects/{c.project['id']}"
    return c


@pytest.fixture
def join(ana, make_user):
    def go(role, name="Bo"):
        c = make_user(f"{name.lower()}@example.com", name)
        token = ana.post(ana.url + "/invites", json={"role": role}).json()["invites"][-1]["token"]
        r = c.post(f"/api/invites/{token}")
        assert r.status_code == 200 and r.json()["role"] == role
        c.id = c.get("/api/auth/me").json()["id"]
        return c

    return go


def marble(scene):
    s = copy.deepcopy(scene)
    s["rooms"][0]["floor"]["material"] = "marble"
    return s


# What every kind of person may do. `own` is only for the owner.
ROUTES = [
    ("view", "get", "", None),
    ("view", "get", "/sync?revision=1", None),
    ("view", "get", "/renders", None),
    ("view", "get", "/references", None),
    ("view", "post", "/copy", None),
    ("edit", "patch", "", {"name": "New"}),
    ("edit", "get", "/budget", None),
    ("edit", "put", "/budget", {"budget": {}, "revision": 1}),
    ("edit", "post", "/designs", {"name": "v"}),
    ("edit", "get", "/versions", None),
    ("edit", "get", "/talks", None),
    ("edit", "post", "/talks", {"message": "a", "reply": "b"}),
    ("own", "get", "/sharing", None),
    ("own", "put", "/sharing/link", None),
    ("own", "post", "/invites", {"role": "view"}),
    ("own", "delete", "", None),
]


@pytest.mark.parametrize("need,method,path,body", ROUTES)
def test_each_person_can_do_what_they_may(ana, join, make_user, need, method, path, body):
    people = {
        "nobody": TestClient(app),
        "stranger": make_user("eve@example.com"),
        "view": join("view", "Vi"),
        "edit": join("edit", "Ed"),
        "own": ana,
    }
    rank = ["view", "edit", "own"]
    more = {} if body is None else {"json": body}
    for who, c in people.items():
        status = getattr(c, method)(ana.url + path, **more).status_code
        if who == "nobody":
            assert status == 401
        elif who == "stranger":
            assert status == 404
        elif rank.index(who) < rank.index(need):
            assert status == 403
        else:
            assert status < 300 or (who == "own" and status == 409)


def test_an_invitation_works_once(ana, make_user):
    token = ana.post(ana.url + "/invites", json={"role": "view"}).json()["invites"][0]["token"]
    url = f"/api/invites/{token}"
    assert TestClient(app).get(url).status_code == 401
    assert ana.post(url).json()["role"] == "owner"  # and it is still there
    bo, eve = make_user("bo@example.com", "Bo"), make_user("eve@example.com", "Eve")
    assert bo.get(url).json() == {"project": "Cafe", "owner": "Ana", "role": "view"}
    assert bo.post(url).status_code == 200
    assert eve.post(url).status_code == 404
    state = ana.get(ana.url + "/sharing").json()
    assert state["invites"] == [] and [m["name"] for m in state["members"]] == ["Bo"]


def test_invitations_can_be_taken_back(ana, make_user):
    i = ana.post(ana.url + "/invites", json={"role": "edit"}).json()["invites"][0]
    assert ana.delete(f"{ana.url}/invites/{i['id']}").json()["invites"] == []
    assert make_user("bo@example.com").post(f"/api/invites/{i['token']}").status_code == 404


def test_shared_projects_have_their_own_list(ana, join):
    bo = join("view")
    assert bo.get("/api/projects").json()["total_all"] == 0
    p = bo.get("/api/projects", params={"shared": True}).json()["items"][0]
    assert (p["name"], p["role"], p["owner"]) == ("Cafe", "view", "Ana")
    assert ana.get("/api/projects", params={"shared": True}).json()["total_all"] == 0
    ana.delete(ana.url)
    assert bo.get("/api/projects", params={"shared": True}).json()["items"] == []


def test_roles_change_and_people_leave(ana, join, scene):
    bo = join("view")
    who = f"{ana.url}/members/{bo.id}"
    change = {"scene": marble(scene), "revision": 1}
    assert bo.patch(ana.url, json=change).status_code == 403
    assert bo.patch(who, json={"role": "edit"}).status_code == 403
    assert ana.patch(who, json={"role": "edit"}).json()["members"][0]["role"] == "edit"
    assert bo.patch(ana.url, json=change).status_code == 200
    ed = join("edit", "Ed")
    assert ed.delete(who).status_code == 403
    assert bo.delete(who).status_code == 204 and bo.get(ana.url).status_code == 404
    assert ana.delete(f"{ana.url}/members/{ed.id}").status_code == 204
    assert ed.get(ana.url).status_code == 404


def test_the_read_only_link(ana, make_user):
    link = ana.put(ana.url + "/sharing/link").json()["link"]
    assert ana.put(ana.url + "/sharing/link").json()["link"] == link
    url, anyone = f"/api/shared/{link}", TestClient(app)
    seen = anyone.get(url).json()
    assert set(seen) == {"name", "category", "owner", "scene"} and seen["owner"] == "Ana"
    assert "example.com" not in str(seen)
    assert anyone.post(url + "/copy").status_code == 401
    # knowing the link does not open the project itself
    bo = make_user("bo@example.com")
    assert bo.get(ana.url).status_code == 404
    mine = bo.post(url + "/copy").json()
    assert (mine["name"], mine["role"], mine["revision"]) == ("Cafe, copy", "owner", 1)
    assert mine["scene"] == ana.project["scene"]
    assert ana.delete(ana.url + "/sharing/link").json()["link"] is None
    assert anyone.get(url).status_code == 404
    assert ana.put(ana.url + "/sharing/link").json()["link"] != link


def test_nobody_saves_over_changes_they_have_not_seen(ana, join, scene):
    bo = join("edit")
    first = bo.patch(ana.url, json={"scene": marble(scene), "revision": 1})
    assert first.json()["revision"] == 2
    late = {"scene": scene, "revision": 1}
    assert ana.patch(ana.url, json=late).status_code == 409
    assert ana.patch(ana.url, json={"scene": scene}).status_code == 422
    assert ana.get(ana.url).json()["scene"]["rooms"][0]["floor"]["material"] == "marble"
    news = ana.get(ana.url + "/sync", params={"revision": 1}).json()
    assert news["revision"] == 2 and news["project"]["role"] == "owner"
    assert ana.patch(ana.url, json={"scene": scene, "revision": 2}).json()["revision"] == 3
    # saving the same thing again is not a change
    assert ana.patch(ana.url, json={"scene": scene, "revision": 3}).json()["revision"] == 3


def test_people_see_who_else_is_here(ana, join):
    bo = join("view")
    at = {"revision": 1}
    assert bo.get(ana.url + "/sync", params=at).json()["others"] == []
    seen = ana.get(ana.url + "/sync", params=at).json()
    assert seen["others"] == ["Bo"] and seen["project"] is None
    assert bo.get(ana.url + "/sync", params=at).json()["others"] == ["Ana"]


def test_history_keeps_how_it_was(ana, scene, monkeypatch):
    revision = 1

    def save(color, **more):
        nonlocal revision
        s = copy.deepcopy(ana.project["scene"])
        s["rooms"][0]["floor"]["color"] = color
        r = ana.patch(ana.url, json={"scene": s, "revision": revision} | more)
        revision = r.json()["revision"]
        return ana.get(ana.url + "/versions").json()

    save("#111111")
    rows = save("#222222")  # soon after: the same stretch of work
    assert len(rows) == 1
    old = ana.get(f"{ana.url}/versions/{rows[0]['id']}").json()
    assert old["scene"] == ana.project["scene"]
    rows = save("#333333", replace=True)  # but never when everything is replaced
    assert len(rows) == 2
    kept = ana.get(f"{ana.url}/versions/{rows[0]['id']}").json()["scene"]["rooms"][0]["floor"]
    assert kept["color"] == "#222222"
    monkeypatch.setattr(projects_api, "VERSION_EVERY", timedelta(0))
    monkeypatch.setattr(projects_api, "VERSIONS_KEPT", 3)
    assert [len(save(f"#44444{i}")) for i in range(4)] == [3, 3, 3, 3]
    # a version only opens through its own project
    other = ana.post(ana.url + "/copy").json()["id"]
    url = f"/api/projects/{other}/versions/{rows[0]['id']}"
    assert ana.get(url).status_code == 404


def test_the_talk_with_the_assistant_is_kept(ana, join):
    talk = {"message": "marble floor", "reply": "Done.", "changes": ["Main: marble floor"]}
    ana.post(ana.url + "/talks", json=talk)
    join("edit").post(ana.url + "/talks", json=talk | {"message": "more light"})
    kept = ana.get(ana.url + "/talks").json()
    assert [t["message"] for t in kept] == ["marble floor", "more light"]
    assert kept[0]["changes"] == talk["changes"]


def test_pictures_follow_the_same_rules(ana, join, make_user):
    ask = {"name": "a", "engine": "browser", "quality": "preview", "size": [640, 360]}
    r = ana.post(ana.url + "/renders", json=ask | {"setup": SETUP})
    assert r.status_code == 201, r.text
    vi, eve = join("view", "Vi"), make_user("eve@example.com")
    url = f"/api/renders/{r.json()['id']}"
    assert (vi.get(url).status_code, vi.delete(url).status_code) == (200, 403)
    assert (eve.get(url).status_code, eve.delete(url).status_code) == (404, 404)
