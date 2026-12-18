from copy import deepcopy

import pytest
from pydantic import ValidationError

from app.scheduling.models import ProposalSnapshot
from app.scheduling.validator import validate_snapshot


def result(payload):
    return validate_snapshot(ProposalSnapshot.model_validate(payload))


def codes(payload):
    return {i.code for i in result(payload).issues}


def cohort(program="IN", semester="1", compulsory=True, repeater=False):
    return dict(program=program, semester=semester, compulsory=compulsory, repeater=repeater)


def test_valid_snapshot_and_no_mutation(snapshot):
    before = deepcopy(snapshot)
    model = ProposalSnapshot.model_validate(snapshot)
    model_before = model.model_dump()
    assert validate_snapshot(model).model_dump() == {"valid": True, "issues": []}
    assert model.model_dump() == model_before
    assert snapshot == before


def test_h02_compulsory_overlap(snapshot):
    for event in snapshot["events"]:
        event["cohorts"] = [cohort()]
    assert "H02" in codes(snapshot)
    snapshot["events"][1]["cohorts"][0]["compulsory"] = False
    assert "H02" not in codes(snapshot)


def test_h03_second_examiner_overlap_normalizes_names(snapshot):
    snapshot["events"][1]["secondExaminer"] = "  DR A "
    matches = [i for i in result(snapshot).issues if i.code == "H03"]
    assert len(matches) == 1
    assert matches[0].sitting_keys == ["A:1", "B:1"]
    snapshot["sittings"][1]["slotId"] = "second"
    assert "H03" not in codes(snapshot)


@pytest.mark.parametrize("slot_id,blocked", [("", True), ("first", True), ("second", False)])
def test_h03_examiner_block(snapshot, slot_id, blocked):
    snapshot["events"][0]["secondExaminer"] = "Dr C"
    snapshot["constraints"]["blocks"] = [dict(id="b", kind="examiner", target=" DR C ",
                                            date="2027-01-21", slotId=slot_id)]
    assert ("H03" in codes(snapshot)) is blocked


@pytest.mark.parametrize("digital,room,code", [(False, "LAB", "H08"), (True, "M1.01", "H11")])
def test_room_type(snapshot, digital, room, code):
    snapshot["events"][0]["digital"] = digital
    snapshot["sittings"][0]["room"] = room
    assert code in codes(snapshot)
    snapshot["sittings"][0]["room"] = "LAB" if digital else "M1.01"
    assert code not in codes(snapshot)


def test_h15_same_cohort_day_even_without_time_overlap(snapshot):
    for event in snapshot["events"]:
        event["cohorts"] = [cohort()]
    snapshot["sittings"][1]["slotId"] = "third"
    assert "H15" in codes(snapshot)
    assert "H02" not in codes(snapshot)
    snapshot["events"][1]["cohorts"][0]["repeater"] = True
    assert "H15" not in codes(snapshot)
    snapshot["events"][1]["cohorts"][0] = cohort(semester="3")
    assert "H15" not in codes(snapshot)
    snapshot["events"][1]["cohorts"][0] = cohort()
    snapshot["sittings"][1]["date"] = "2027-01-22"
    assert "H15" not in codes(snapshot)


@pytest.mark.parametrize("gap,violates", [(0, True), (29, True), (30, False), (31, False)])
def test_h16_minimum_programme_gap_uses_duration(snapshot, gap, violates):
    snapshot["events"][1]["programs"] = [" in "]
    snapshot["events"][0]["duration"] = 60 - gap if gap else 60
    snapshot["constraints"]["slots"][1].update(start="10:00", end="11:00")
    snapshot["sittings"][1]["slotId"] = "second"
    assert ("H16" in codes(snapshot)) is violates


@pytest.mark.parametrize("historical", [True, False])
@pytest.mark.parametrize("reverse", [True, False])
def test_h20_one_sided_pair_is_undirected(snapshot, historical, reverse):
    snapshot["registrationConflicts"] = {"B": ["A"]} if reverse else {"A": ["B"]}
    snapshot["registrationSource"] = {"historical": historical}
    matches = [i for i in result(snapshot).issues if i.code == "H20"]
    assert len(matches) == 1
    assert matches[0].params == {"historical": historical}
    snapshot["sittings"][1]["slotId"] = "second"
    assert "H20" not in codes(snapshot)


def test_h20_counts_alone_do_not_invent_student_conflicts(snapshot):
    assert "H20" not in codes(snapshot)


def test_h07_checks_all_rooms_and_actual_exam_end(snapshot):
    snapshot["sittings"][0]["secondRoom"] = "M1.02"
    assert "H07" in codes(snapshot)
    snapshot["sittings"][1]["slotId"] = "second"
    assert "H07" not in codes(snapshot)
    snapshot["events"][0]["duration"] = 120
    assert "H07" in codes(snapshot)


def test_capacity_adjacent_split_and_remainder(snapshot):
    snapshot["events"][0]["students"] = 60
    assert "CAPACITY" in codes(snapshot)
    snapshot["sittings"][0]["secondRoom"] = "M1.02"
    assert "CAPACITY" not in codes(snapshot)
    snapshot["sittings"][0]["secondRoom"] = "M2.03"
    assert "ROOM_ADJACENCY" in codes(snapshot)
    snapshot["events"][0].update(students=61, sittings=2)
    snapshot["sittings"][0].pop("secondRoom")
    assert "CAPACITY" in codes(snapshot)  # 31 students in sitting 1


def test_capacity_digital_total_not_equal_per_sitting(snapshot):
    snapshot["rooms"][3]["capacity"] = 30
    snapshot["events"] = [snapshot["events"][0]]
    snapshot["events"][0].update(digital=True, sittings=2, students=50)
    snapshot["sittings"] = [snapshot["sittings"][0], dict(snapshot["sittings"][0], number=2, slotId="second")]
    for sitting in snapshot["sittings"]:
        sitting["room"] = "LAB"
    assert result(snapshot).valid
    snapshot["events"][0]["students"] = 61
    assert "CAPACITY" in codes(snapshot)
    snapshot["events"][0]["allowedRooms"] = []
    assert "ALLOWED_ROOM" in codes(snapshot)


@pytest.mark.parametrize("kind,target", [("date", ""), ("room", "M1.01")])
def test_unavailability(snapshot, kind, target):
    snapshot["constraints"]["blocks"] = [dict(id="b", kind=kind, target=target, date="2027-01-21")]
    assert "UNAVAILABLE" in codes(snapshot)
    snapshot["constraints"]["blocks"][0]["date"] = "2027-01-22"
    assert "UNAVAILABLE" not in codes(snapshot)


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


def test_fixed_and_manual_locks_from_json_keys(snapshot):
    snapshot["events"][0]["sittingRules"] = {"1": {
        "time": {"kind": "slot", "date": "2027-01-22", "slotId": "third", "start": "13:00", "end": "14:00"},
        "room": "M1.02", "manual": True, "manualSlot": {"start": "13:00", "end": "14:00"},
    }}
    assert {"FIXED_DATE", "FIXED_SLOT", "FIXED_ROOM", "MANUAL_SLOT"} <= codes(snapshot)
    snapshot["events"][0]["sittingRules"]["1"] = {"time": {"kind": "date", "date": "2027-01-21"}}
    assert result(snapshot).valid


@pytest.mark.parametrize("digital,gap,valid", [(False, 15, True), (False, 30, False), (True, 15, True), (True, 30, True), (True, 14, False)])
def test_multiple_sittings_gap(snapshot, digital, gap, valid):
    snapshot["events"] = [snapshot["events"][0]]
    snapshot["events"][0].update(sittings=2, digital=digital)
    snapshot["sittings"] = [snapshot["sittings"][0], dict(snapshot["sittings"][0], number=2, slotId="second")]
    for sitting in snapshot["sittings"]:
        sitting["room"] = "LAB" if digital else "M1.01"
    snapshot["constraints"]["slots"][1].update(start=f"10:{gap:02}", end="11:30")
    assert result(snapshot).valid is valid
    snapshot["sittings"][1]["date"] = "2027-01-22"
    assert ("H10" if digital else "H06") in codes(snapshot)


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


def test_duration_and_written_room_limit(snapshot):
    snapshot["events"][0]["duration"] = 0
    assert "DURATION" in codes(snapshot)
    snapshot["events"][0]["duration"] = 61
    assert "SLOT_DURATION" in codes(snapshot)
    snapshot["sittings"][0].update(secondRoom="M1.02", thirdRoom="M2.03")
    assert "ROOM_COUNT" in codes(snapshot)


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


def test_moving_to_another_day_clears_programme_conflicts(snapshot):
    for event in snapshot["events"]:
        event.update(programs=["IN"], cohorts=[cohort()])
    snapshot["sittings"][1]["date"] = "2027-01-22"
    assert result(snapshot).valid


def test_back_to_back_exams_do_not_overlap(snapshot):
    snapshot["constraints"]["slots"][1].update(start="10:00", end="11:00")
    snapshot["sittings"][1].update(slotId="second", room="M1.01")
    snapshot["events"][1]["examiner"] = "Dr A"
    snapshot["registrationConflicts"] = {"A": ["B"]}
    assert result(snapshot).valid
