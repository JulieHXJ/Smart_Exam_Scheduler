"""Shared fixture loading and backend results; not a second rule implementation."""
from copy import deepcopy
import json
from pathlib import Path

from pydantic import ValidationError
from app.scheduling.models import Constraints, ProposalSnapshot
from app.scheduling.rules.shared_exams import ResolutionRequest, resolve
from app.scheduling.validator import validate_snapshot

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "validator-parity.json"


def load_cases():
    return json.loads(FIXTURE.read_text())


def modified(base, assignments):
    result = deepcopy(base)
    for path, value in assignments.items():
        keys = path.split(".")
        current = result
        for key in keys[:-1]:
            current = current[int(key)] if isinstance(current, list) else current[key]
        key = int(keys[-1]) if isinstance(current, list) else keys[-1]
        current[key] = deepcopy(value)
    return result


def issue_family(issue):
    if issue.code == "H03" and issue.reason == "examiner":
        return "UNAVAILABLE"  # Legacy combines date/room/examiner unavailability text.
    if issue.code in {"UNKNOWN_REFERENCE", "INVALID_SITTING"}:
        return "REFERENCE"
    return issue.code


def validation_result(payload):
    result = validate_snapshot(ProposalSnapshot.model_validate(payload))
    return {
        "valid": result.valid,
        "errors": sorted({issue_family(i) for i in result.issues if i.severity == "error"}),
        "warnings": sorted({issue_family(i) for i in result.issues if i.severity == "warning"}),
    }


def all_results():
    cases = load_cases()
    placements = {c["id"]: validation_result(modified(cases["baseline"], c["set"])) for c in cases["placements"]}
    constraints = {}
    for c in cases["constraints"]:
        try:
            Constraints.model_validate(modified(cases["baseline"]["constraints"], c["set"]))
            constraints[c["id"]] = True
        except ValidationError:
            constraints[c["id"]] = False
    return {"placements": placements, "constraints": constraints,
            "shared": {c["id"]: resolve(ResolutionRequest.model_validate(c)) for c in cases["shared"]}}
