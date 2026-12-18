from copy import deepcopy

import pytest
from fastapi.testclient import TestClient

from app.auth.core import get_current_user
from app.data import demo_plan
from app.main import app


@pytest.fixture
def client():
    previous = app.dependency_overrides.get(get_current_user)
    app.dependency_overrides[get_current_user] = lambda: {"email": "tester@example.org", "role": "tester"}
    with TestClient(app) as client:
        yield client
    if previous is None:
        app.dependency_overrides.pop(get_current_user, None)
    else:
        app.dependency_overrides[get_current_user] = previous


def payload():
    return {
        "constraints": {
            "periods": [{"start": "2027-01-21", "end": "2027-01-21"}],
            "weekdays": [4], "slots": [{"id": "s", "start": "09:00", "end": "10:00"}], "blocks": [],
        },
        "events": [{"code": "A", "duration": 60, "students": 10, "digital": False, "sittings": 1, "excluded": False}],
        "rooms": [{"code": "M1.01", "capacity": 30, "digital": False}],
        "sittings": [{"code": "A", "number": 1, "date": "2027-01-21", "slotId": "s", "room": "M1.01"}],
    }


def test_validate_without_mutating_demo_or_request(client):
    names = ("proposals", "proposal_metadata", "schedules", "current_schedules", "data_revision", "room_unavailability")
    before = {name: deepcopy(getattr(demo_plan, name)) for name in names}
    body = payload()
    original = deepcopy(body)
    for _ in range(2):
        response = client.post("/api/scheduling/validate", json=body)
        assert response.status_code == 200
        assert response.json() == {"valid": True, "issues": []}
    assert body == original
    assert before == {name: getattr(demo_plan, name) for name in names}


def test_structured_domain_failure_returns_200(client):
    body = payload()
    body["sittings"][0]["room"] = "unknown"
    response = client.post("/api/scheduling/validate", json=body)
    assert response.status_code == 200
    data = response.json()
    assert data["valid"] is False
    issue = data["issues"][0]
    assert issue == {"code": "UNKNOWN_REFERENCE", "reason": "room", "severity": "error",
                     "sittingKeys": ["A:1"], "params": {"rooms": ["unknown"]}}
    assert all("message" not in issue for issue in data["issues"])


def test_malformed_request_returns_422(client):
    body = payload()
    body["constraints"]["slots"][0]["start"] = "99:00"
    assert client.post("/api/scheduling/validate", json=body).status_code == 422


def test_validate_requires_authentication():
    with TestClient(app) as client:
        assert client.post("/api/scheduling/validate", json=payload()).status_code == 401
