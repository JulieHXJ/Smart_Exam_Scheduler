import pytest
from .helpers import codes, result, cohort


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


def test_moving_to_another_day_clears_programme_conflicts(snapshot):
    for event in snapshot["events"]:
        event.update(programs=["IN"], cohorts=[cohort()])
    snapshot["sittings"][1]["date"] = "2027-01-22"
    assert result(snapshot).valid
