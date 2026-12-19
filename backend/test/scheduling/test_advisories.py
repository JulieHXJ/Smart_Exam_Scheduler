from copy import deepcopy
from app.scheduling.models import ProposalSnapshot
from app.scheduling.validator import validate_snapshot
from .parity_support import load_cases, modified


def test_s05_is_actionable_warning_and_not_a_confirmation_blocker():
    cases = load_cases()
    scenario = next(c for c in cases["placements"] if c["id"] == "s05-three-exams")
    snapshot = ProposalSnapshot.model_validate(modified(cases["baseline"], scenario["set"]))
    result = validate_snapshot(snapshot)
    assert result.valid
    assert len(result.issues) == 1
    assert result.issues[0].code == "S05" and result.issues[0].severity == "warning"
    assert result.issues[0].params == dict(date="2027-01-21", program="IN", eventCodes=["A", "B", "C"], actual=3, target=2)


def test_s05_counts_an_exam_once_even_with_multiple_sittings(snapshot):
    snapshot = deepcopy(snapshot)
    snapshot["constraints"]["dailyProgrammeTarget"] = 1
    snapshot["events"] = [dict(snapshot["events"][0], sittings=2)]
    snapshot["sittings"] = [snapshot["sittings"][0], dict(snapshot["sittings"][0], number=2, slotId="second")]
    result = validate_snapshot(ProposalSnapshot.model_validate(snapshot))
    assert all(i.code != "S05" for i in result.issues)


def test_no_passed_checks_or_generic_information_are_emitted(snapshot):
    snapshot["events"][0].update(students=None, examiner="", cohorts=[])
    result = validate_snapshot(ProposalSnapshot.model_validate(snapshot))
    assert result.valid and result.issues == []
