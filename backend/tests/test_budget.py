import pytest


@pytest.fixture
def ana(make_user, scene):
    client = make_user()
    body = {"name": "Cafe", "category": "cafe", "scene": scene}
    client.url = f"/api/projects/{client.post('/api/projects', json=body).json()['id']}/budget"
    return client


def test_a_budget_starts_without_prices_and_is_kept(ana):
    first = ana.get(ana.url).json()
    assert first["lines"] == {} and first["extras"] == [] and first["currency"] == ""
    assert first["waste"] == {"floor": 10, "wall": 10, "paint": 5, "paper": 15}
    first |= {
        "currency": "₹",
        "limit": 500000,
        "lines": {"floors|marble|#f1efec|60": {"price": 1500, "quantity": None}},
        "extras": [{"id": "a", "name": "Delivery", "quantity": 1, "price": 2000}],
    }
    assert ana.put(ana.url, json=first).json() == first
    assert ana.get(ana.url).json() == first


@pytest.mark.parametrize(
    "wrong",
    [
        {"coats": 0},
        {"waste": {"floor": 500}},
        {"lines": {"a": {"price": -1}}},
        {"lines": {"a": {"cost": 1}}},
        {"extras": [{"id": "a", "name": ""}]},
        {"owner_id": "someone"},
    ],
)
def test_wrong_budgets_are_refused(ana, wrong):
    assert ana.put(ana.url, json=wrong).status_code == 422
    assert ana.get(ana.url).json()["extras"] == []


def test_budgets_are_private(ana, make_user):
    other = make_user("ben@example.com")
    assert other.get(ana.url).status_code == 404
    assert other.put(ana.url, json={}).status_code == 404
