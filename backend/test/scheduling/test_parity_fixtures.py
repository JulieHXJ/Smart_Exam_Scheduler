import pytest
from .parity_support import all_results, load_cases

CASES = load_cases()
RESULTS = all_results()


@pytest.mark.parametrize("case", CASES["placements"], ids=lambda c: c["id"])
def test_backend_placement_business_scenarios(case):
    expected = case.get("backend", case["expected"])
    result = RESULTS["placements"][case["id"]]
    assert result["errors"] == sorted(expected["errors"])
    assert result["warnings"] == sorted(expected["warnings"])
    assert result["valid"] == (not expected["errors"])
    if case.get("difference"):
        assert case["difference"] in {"whole-proposal-completeness", "excluded-placement-hardening", "cohort-normalization"}
    assert bool(case.get("difference")) == (case["expected"] != expected)


@pytest.mark.parametrize("case", CASES["constraints"], ids=lambda c: c["id"])
def test_backend_constraint_scenarios(case):
    assert RESULTS["constraints"][case["id"]] is case["valid"]
