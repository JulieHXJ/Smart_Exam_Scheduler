from copy import deepcopy
import pytest
from pydantic import ValidationError
from app.scheduling.models import ProposalSnapshot
from app.scheduling.validator import validate_snapshot
from .helpers import codes, result


def test_valid_snapshot_and_no_mutation(snapshot):
    before = deepcopy(snapshot)
    model = ProposalSnapshot.model_validate(snapshot)
    model_before = model.model_dump()
    assert validate_snapshot(model).model_dump() == {"valid": True, "issues": []}
    assert model.model_dump() == model_before
    assert snapshot == before


@pytest.mark.parametrize("change,code", [
    ({"code": "missing"}, "UNKNOWN_REFERENCE"),
    ({"room": "missing"}, "UNKNOWN_REFERENCE"),
    ({"slotId": "missing"}, "UNKNOWN_REFERENCE"),
    ({"secondRoom": "M1.01"}, "INVALID_SITTING"),
    ({"room": ""}, "INVALID_SITTING"),
    ({"number": 2}, "INVALID_SITTING"),
    ({"date": "2027-01-23"}, "EXAM_DATE"),  # Saturday
    ({"date": "2027-02-01"}, "EXAM_DATE"),
])
def test_invalid_references_and_placements(snapshot, change, code):
    snapshot["sittings"][0].update(change)
    assert code in codes(snapshot)


def test_excluded_and_missing_sittings(snapshot):
    snapshot["events"][0]["excluded"] = True
    assert "EXCLUDED_EXAM" in codes(snapshot)
    snapshot["sittings"].pop(0)
    assert result(snapshot).valid
    snapshot["events"][0]["excluded"] = False
    assert "UNSCHEDULED_SITTING" in codes(snapshot)


@pytest.mark.parametrize("mutation", [
    lambda p: p["rooms"].append(p["rooms"][0]),
    lambda p: p["events"].append(p["events"][0]),
    lambda p: p["sittings"].append(p["sittings"][0]),
    lambda p: p["constraints"]["slots"][0].update(start="25:00"),
    lambda p: p["constraints"]["slots"][0].update(end="08:00"),
    lambda p: p["constraints"]["slots"][1].update(start="09:30"),
    lambda p: p["sittings"][0].update(date="2027-02-30"),
    lambda p: p["events"][0].update(sittings=0),
    lambda p: p["events"][0].update(students=-1),
    lambda p: p["events"][0].update(students=True),
    lambda p: p["constraints"].update(weekdays=[]),
])
def test_malformed_snapshot_is_rejected(snapshot, mutation):
    mutation(snapshot)
    with pytest.raises(ValidationError):
        ProposalSnapshot.model_validate(snapshot)


@pytest.mark.parametrize("reference", ["block_room", "block_slot", "allowed_room", "fixed_room", "fixed_slot", "registration_event"])
def test_unknown_nested_references(snapshot, reference):
    if reference.startswith("block"):
        snapshot["constraints"]["blocks"] = [dict(id="b", kind="room", target="M1.01", date="2027-01-21")]
        block = snapshot["constraints"]["blocks"][0]
        block["target" if reference == "block_room" else "slotId"] = "missing"
    elif reference == "allowed_room":
        snapshot["events"][0]["allowedRooms"] = ["missing"]
    elif reference == "fixed_room":
        snapshot["events"][0]["sittingRules"] = {"1": {"room": "missing"}}
    elif reference == "fixed_slot":
        snapshot["events"][0]["sittingRules"] = {"1": {"time": dict(kind="slot", date="2027-01-21", slotId="missing", start="09:00", end="10:00")}}
    else:
        snapshot["registrationConflicts"] = {"A": ["missing"]}
    assert any(i.code == "UNKNOWN_REFERENCE" and i.reason == reference for i in result(snapshot).issues)
