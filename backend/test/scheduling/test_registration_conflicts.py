import pytest
from .helpers import codes, result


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
