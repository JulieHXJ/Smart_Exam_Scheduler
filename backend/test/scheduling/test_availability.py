import pytest
from .helpers import codes, result, cohort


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


def test_h07_checks_all_rooms_and_actual_exam_end(snapshot):
    snapshot["sittings"][0]["secondRoom"] = "M1.02"
    assert "H07" in codes(snapshot)
    snapshot["sittings"][1]["slotId"] = "second"
    assert "H07" not in codes(snapshot)
    snapshot["events"][0]["duration"] = 120
    assert "H07" in codes(snapshot)


@pytest.mark.parametrize("kind,target", [("date", ""), ("room", "M1.01")])
def test_unavailability(snapshot, kind, target):
    snapshot["constraints"]["blocks"] = [dict(id="b", kind=kind, target=target, date="2027-01-21")]
    assert "UNAVAILABLE" in codes(snapshot)
    snapshot["constraints"]["blocks"][0]["date"] = "2027-01-22"
    assert "UNAVAILABLE" not in codes(snapshot)


def test_back_to_back_exams_do_not_overlap(snapshot):
    snapshot["constraints"]["slots"][1].update(start="10:00", end="11:00")
    snapshot["sittings"][1].update(slotId="second", room="M1.01")
    snapshot["events"][1]["examiner"] = "Dr A"
    snapshot["registrationConflicts"] = {"A": ["B"]}
    assert result(snapshot).valid
