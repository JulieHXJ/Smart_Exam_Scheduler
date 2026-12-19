from copy import deepcopy
import pytest
from app.scheduling.rules.shared_exams import (
    SharedReference, active_mappings, grouped_exams, registration_count,
    registration_conflicts, registration_issues, shared_code,
)
from .parity_support import load_cases

CASES = load_cases()["shared"]


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["id"])
def test_shared_resolution_never_mutates_reference_or_counts(case):
    before = deepcopy(case)
    reference = SharedReference.model_validate(case["reference"])
    original = reference.model_dump()
    for code in case["codes"]:
        canonical = shared_code(code, reference)
        registration_count(canonical, case["registrations"], reference)
    registration_conflicts(case["conflictPairs"], reference)
    assert reference.model_dump() == original
    assert case == before


def test_shared_chain_aggregates_each_member_once_and_drops_internal_pairs():
    reference = SharedReference.model_validate({"exams": [{"code": c} for c in ["A", "A", "B", "C"]],
        "mappings": [{"code": "A", "sharedCode": "B"}, {"code": "B", "sharedCode": "C"}]})
    assert list(grouped_exams(reference)) == ["C"]
    assert registration_count("C", {"A": 10, "B": 5, "C": 20}, reference) == 35
    assert registration_conflicts([["A", "B"], ["A", "X"], ["C", "X"]], reference) == {"C": ["X"], "X": ["C"]}


def test_scoped_mapping_needs_both_programme_and_spo_endpoints():
    reference = SharedReference.model_validate({"exams": [{"code": "A", "program": "IN", "spo": "2024"},
        {"code": "B", "program": "WI", "spo": "2024"}], "mappings": [{"code": "A", "sharedCode": "B",
        "sourceProgram": "IN", "sourceSpo": "2024", "targetProgram": "WI", "targetSpo": "2024"}]})
    assert shared_code("A", reference) == "B" and len(active_mappings(reference)) == 1
    reference.exams[1].spo = "2019"
    assert shared_code("A", reference) == "A" and active_mappings(reference) == []


def test_cycle_falls_back_to_each_original_code_without_infinite_traversal():
    reference = SharedReference.model_validate({"mappings": [{"code": "A", "sharedCode": "B"}, {"code": "B", "sharedCode": "A"}]})
    assert [shared_code(c, reference) for c in ["A", "B", "X"]] == ["A", "B", "X"]


def test_missing_exam_numbers_are_not_grouped_or_auto_matched():
    reference = SharedReference.model_validate({"exams": [{"code": ""}, {"code": ""}, {"code": "A"}]})
    assert shared_code("", reference) == ""
    assert list(grouped_exams(reference)) == ["A"]
    assert registration_issues(reference, ["", "X", "A"]) == ["", "X"]


def test_canonical_count_not_in_reference_takes_priority_over_alias_count():
    reference = SharedReference.model_validate({"exams": [{"code": "A"}], "mappings": [{"code": "A", "sharedCode": "C"}]})
    assert registration_count("C", {"A": 10, "C": 20}, reference) == 20
    assert registration_count("C", {"A": 10}, reference) == 10
    assert registration_count("C", {}, reference) is None
    assert registration_count("C", {"A": 0}, reference) == 0


def test_null_scope_fields_are_absent_scope_as_in_legacy():
    reference = SharedReference.model_validate({"mappings": [{"code": "A", "sharedCode": "B", "sourceProgram": None}]})
    assert shared_code("A", reference) == "B"
