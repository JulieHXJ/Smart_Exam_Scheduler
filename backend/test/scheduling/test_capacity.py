import pytest
from .helpers import codes, result


@pytest.mark.parametrize("digital,room,code", [(False, "LAB", "H08"), (True, "M1.01", "H11")])
def test_room_type(snapshot, digital, room, code):
    snapshot["events"][0]["digital"] = digital
    snapshot["sittings"][0]["room"] = room
    assert code in codes(snapshot)
    snapshot["sittings"][0]["room"] = "LAB" if digital else "M1.01"
    assert code not in codes(snapshot)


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


def test_duration_and_written_room_limit(snapshot):
    snapshot["events"][0]["duration"] = 0
    assert "DURATION" in codes(snapshot)
    snapshot["events"][0]["duration"] = 61
    assert "SLOT_DURATION" in codes(snapshot)
    snapshot["sittings"][0].update(secondRoom="M1.02", thirdRoom="M2.03")
    assert "ROOM_COUNT" in codes(snapshot)
