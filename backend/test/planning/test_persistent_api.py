from copy import deepcopy

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.auth.core import get_current_user
from app.main import app
from app.planning.service import PlanningService

ROOT = "/api/planning"


def confirmation(proposal):
    return dict(expectedEditRevision=proposal["editRevision"], expectedCycleRevision=proposal["revision"],
                expectedReferenceRevision=proposal["referenceRevision"])


def test_fresh_migration_has_no_demo_data(client, clean_db):
    assert client.get(ROOT + "/cycles").json() == []
    assert client.get(ROOT + "/reference").json() == {
        "revision": 0, "reference": {"rooms": [], "exams": [], "mappings": [], "history": []}, "imports": []}
    with clean_db.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "0003"
        assert conn.scalar(text("SELECT count(*) FROM study_plans")) == 0
        assert conn.scalar(text("SELECT count(*) FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE 'planning_%' AND rowsecurity")) == 4


def test_roundtrip_audit_metadata_registrations_and_sittings(client, clean_db, seeded):
    proposal = client.get(ROOT + "/proposals/" + seeded["id"]).json()
    assert proposal["snapshot"]["events"][0]["students"] == 25  # server registration count
    assert proposal["snapshot"]["events"][0]["tags"] == ["persist me"]
    assert proposal["snapshot"]["events"][0]["manual"] is True
    assert proposal["snapshot"]["sittings"][0]["room"] == "M1.01"
    cycle = client.get(ROOT + "/cycles/ws-2026").json()
    assert cycle["inputs"]["registrationDetails"]["A"]["programmes"] == ["IIS"]
    assert cycle["inputs"]["registrationImport"]["previous"] is None
    assert client.get(ROOT + "/reference").json()["imports"][0]["audit"]["excluded"] == ["oral"]
    # Simulate another worker / fresh SQLAlchemy pool, with no Python store state.
    clean_db.dispose()
    with Session(clean_db) as session:
        stored = PlanningService(session, "other@example.org").get_proposal(seeded["id"])
        assert stored["snapshot"] == proposal["snapshot"]


def test_save_validate_confirm_and_immutable_history(client, data, seeded):
    proposal_id = seeded["id"]
    assert client.post(f"{ROOT}/proposals/{proposal_id}/validate").json()["valid"] is True
    body = deepcopy(data["proposal"])
    body["expectedEditRevision"] = 0
    body["draft"]["sittings"][0]["date"] = "2027-01-22"
    updated = client.put(f"{ROOT}/proposals/{proposal_id}", json=body)
    assert updated.status_code == 200, updated.text
    updated = updated.json()
    assert updated["editRevision"] == 1
    assert len(updated["snapshot"]["sittings"]) == 1
    confirmed = client.post(f"{ROOT}/proposals/{proposal_id}/confirm", json=confirmation(updated))
    assert confirmed.status_code == 200, confirmed.text
    confirmed = confirmed.json()
    assert confirmed["status"] == "confirmed" and confirmed["confirmedAt"]
    assert client.get(ROOT + "/cycles/ws-2026").json()["currentProposalId"] == proposal_id
    assert client.put(f"{ROOT}/proposals/{proposal_id}", json=body).status_code == 409
    assert client.post(f"{ROOT}/proposals/{proposal_id}/confirm", json=confirmation(confirmed)).status_code == 409
    second = client.post(ROOT + "/cycles/ws-2026/proposals", json=data["proposal"]).json()
    assert second["version"] == 2 and second["baselineId"] == proposal_id
    assert client.post(f"{ROOT}/proposals/{second['id']}/confirm", json=confirmation(second)).status_code == 200
    assert client.get(f"{ROOT}/proposals/{proposal_id}").json() == confirmed


@pytest.mark.parametrize("kind", ["reference", "cycle", "proposal"])
def test_stale_revisions_reject_confirmation(client, data, seeded, kind):
    confirm_body = confirmation(seeded)
    if kind == "reference":
        update = deepcopy(data["reference"])
        update["expectedRevision"] = 1
        assert client.put(ROOT + "/reference", json=update).status_code == 200
    elif kind == "cycle":
        assert client.put(ROOT + "/cycles/ws-2026", json={"expectedRevision": 0, "inputs": data["cycle"]["inputs"]}).status_code == 200
    else:
        body = {**data["proposal"], "expectedEditRevision": 0}
        assert client.put(f"{ROOT}/proposals/{seeded['id']}", json=body).status_code == 200
    response = client.post(f"{ROOT}/proposals/{seeded['id']}/confirm", json=confirm_body)
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == {"reference": "STALE_REFERENCE", "cycle": "STALE_CYCLE", "proposal": "STALE_PROPOSAL"}[kind]
    assert client.get(ROOT + "/cycles/ws-2026").json()["currentProposalId"] is None
    assert client.get(f"{ROOT}/proposals/{seeded['id']}").json()["status"] == "draft"


def test_parallel_baseline_drafts_cannot_both_confirm(client, data, seeded):
    other = client.post(ROOT + "/cycles/ws-2026/proposals", json=data["proposal"]).json()
    assert client.post(f"{ROOT}/proposals/{seeded['id']}/confirm", json=confirmation(seeded)).status_code == 200
    rejected = client.post(f"{ROOT}/proposals/{other['id']}/confirm", json=confirmation(other))
    assert rejected.status_code == 409
    assert rejected.json()["detail"]["code"] == "BASELINE_CHANGED"


def test_confirm_revalidates_saved_placements_and_rolls_back(client, data, seeded):
    body = deepcopy(data["proposal"])
    body["expectedEditRevision"] = 0
    body["draft"]["sittings"][0]["room"] = "does-not-exist"
    updated = client.put(f"{ROOT}/proposals/{seeded['id']}", json=body)
    assert updated.status_code == 200  # Invalid drafts may be saved for repair.
    response = client.post(f"{ROOT}/proposals/{seeded['id']}/confirm", json=confirmation(updated.json()))
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "VALIDATION_FAILED"
    assert any(i["code"] == "UNKNOWN_REFERENCE" for i in response.json()["detail"]["issues"])
    assert client.get(ROOT + "/cycles/ws-2026").json()["currentProposalId"] is None


def test_registration_edges_are_database_owned(client, data, seeded):
    update = deepcopy(data["cycle"]["inputs"])
    update["registrationConflicts"] = [["A", "B"]]
    assert client.put(ROOT + "/cycles/ws-2026", json={"expectedRevision": 0, "inputs": update}).status_code == 200
    draft = deepcopy(data["proposal"])
    draft["expectedCycleRevision"] = 1
    draft["draft"]["events"].append(dict(draft["draft"]["events"][0], code="B"))
    draft["draft"]["sittings"].append(dict(draft["draft"]["sittings"][0], code="B"))
    saved = client.post(ROOT + "/cycles/ws-2026/proposals", json=draft).json()
    assert saved["snapshot"]["registrationConflicts"] == {"A": ["B"], "B": ["A"]}
    response = client.post(f"{ROOT}/proposals/{saved['id']}/validate").json()
    assert any(i["code"] == "H20" for i in response["issues"])


def test_empty_proposal_cannot_be_confirmed(client, data, seeded):
    draft = deepcopy(data["proposal"])
    draft["draft"] = {"events": [], "sittings": []}
    saved = client.post(ROOT + "/cycles/ws-2026/proposals", json=draft).json()
    response = client.post(f"{ROOT}/proposals/{saved['id']}/confirm", json=confirmation(saved))
    assert response.status_code == 409 and response.json()["detail"]["code"] == "EMPTY_PROPOSAL"


def test_duplicate_cycle_and_stale_reference_writes(client, data, seeded):
    assert client.post(ROOT + "/cycles", json=data["cycle"]).status_code == 409
    assert client.put(ROOT + "/reference", json=data["reference"]).status_code == 409


def test_archive_preserves_history_and_rejects_writes(client, data, seeded):
    assert client.post(ROOT + "/cycles/ws-2026/archive", json={"expectedRevision": 0}).status_code == 200
    assert client.get(ROOT + "/cycles/ws-2026").json()["proposals"][0]["id"] == seeded["id"]
    assert client.post(ROOT + "/cycles/ws-2026/proposals", json=data["proposal"]).status_code == 409


def test_tester_can_read_and_validate_but_not_write(client, identity, data, seeded):
    identity["role"] = "tester"
    assert client.get(ROOT + "/reference").status_code == 200
    assert client.post(f"{ROOT}/proposals/{seeded['id']}/validate").status_code == 200
    assert client.put(ROOT + "/reference", json=data["reference"]).status_code == 403
    assert client.post(ROOT + "/cycles", json=data["cycle"]).status_code == 403
    assert client.post(f"{ROOT}/proposals/{seeded['id']}/confirm", json=confirmation(seeded)).status_code == 403


def test_unauthenticated_access_is_rejected(client):
    override = app.dependency_overrides.pop(get_current_user)
    try:
        assert client.get(ROOT + "/reference").status_code == 401
    finally:
        app.dependency_overrides[get_current_user] = override


@pytest.mark.parametrize("field", ["valid", "version", "status", "confirmedAt"])
def test_server_owned_fields_rejected(client, data, seeded, field):
    body = {**confirmation(seeded), field: True}
    assert client.post(f"{ROOT}/proposals/{seeded['id']}/confirm", json=body).status_code == 422


def test_legacy_demo_endpoints_are_opt_in(client, monkeypatch):
    monkeypatch.delenv("ENABLE_DEMO_API", raising=False)
    for path in ("/api/exams", "/api/rooms", "/api/planning-cycles"):
        response = client.get(path)
        assert response.status_code == 404
        assert response.json()["detail"]["code"] == "DEMO_API_DISABLED"


@pytest.mark.parametrize("historical", [False, True])
def test_canonical_shared_registrations_feed_saved_validation(client, data, historical):
    reference = deepcopy(data["reference"])
    original = reference["reference"]["exams"][0]
    reference["reference"]["exams"] = [dict(original, code=c) for c in ["A", "B", "C"]]
    reference["reference"]["mappings"] = [{"code": "A", "sharedCode": "B"}, {"code": "B", "sharedCode": "C"}]
    assert client.put(ROOT + "/reference", json=reference).status_code == 200
    cycle = deepcopy(data["cycle"])
    cycle["inputs"].update(registrations={"A": 10, "B": 5}, registrationConflicts=[["A", "B"]], registrationSource={"historical": historical})
    assert client.post(ROOT + "/cycles", json=cycle).status_code == 201
    draft = deepcopy(data["proposal"])
    draft["draft"]["events"][0]["code"] = "C"
    draft["draft"]["sittings"][0]["code"] = "C"
    response = client.post(ROOT + "/cycles/ws-2026/proposals", json=draft)
    assert response.status_code == 201, response.text
    saved = response.json()
    assert saved["snapshot"]["events"][0]["students"] == 15
    assert saved["snapshot"]["events"][0]["countSource"] == ("Historical" if historical else "Registered")
    assert saved["snapshot"]["registrationConflicts"] == {}
    assert client.post(f"{ROOT}/proposals/{saved['id']}/validate").json()["valid"] is True
    assert client.post(f"{ROOT}/proposals/{saved['id']}/confirm", json=confirmation(saved)).status_code == 200


def test_noncanonical_draft_is_rejected_without_allocating_version(client, data):
    reference = deepcopy(data["reference"])
    reference["reference"]["mappings"] = [{"code": "A", "sharedCode": "C"}]
    assert client.put(ROOT + "/reference", json=reference).status_code == 200
    assert client.post(ROOT + "/cycles", json=data["cycle"]).status_code == 201
    response = client.post(ROOT + "/cycles/ws-2026/proposals", json=data["proposal"])
    assert response.status_code == 409
    assert response.json()["detail"] == {"code": "NON_CANONICAL_EVENT", "eventCode": "A", "canonicalCode": "C"}
    cycle = client.get(ROOT + "/cycles/ws-2026").json()
    assert cycle["nextProposalVersion"] == 1 and cycle["proposals"] == []


def test_s05_warning_does_not_prevent_transactional_confirmation(client, data):
    assert client.put(ROOT + "/reference", json=data["reference"]).status_code == 200
    cycle = deepcopy(data["cycle"])
    cycle["inputs"]["constraints"]["slots"].extend([
        dict(id="second", start="10:30", end="11:30"), dict(id="third", start="13:00", end="14:00")])
    assert client.post(ROOT + "/cycles", json=cycle).status_code == 201
    draft = deepcopy(data["proposal"])
    event, sitting = draft["draft"]["events"][0], draft["draft"]["sittings"][0]
    draft["draft"]["events"] = [dict(event, code=c, programs=["IN"], students=25) for c in ["A", "B", "C"]]
    draft["draft"]["sittings"] = [dict(sitting, code=c, slotId=s) for c, s in [("A", "first"), ("B", "second"), ("C", "third")]]
    response = client.post(ROOT + "/cycles/ws-2026/proposals", json=draft)
    assert response.status_code == 201, response.text
    saved = response.json()
    result = client.post(f"{ROOT}/proposals/{saved['id']}/validate").json()
    assert result["valid"] is True
    assert [i["code"] for i in result["issues"]] == ["S05"]
    assert client.post(f"{ROOT}/proposals/{saved['id']}/confirm", json=confirmation(saved)).status_code == 200
