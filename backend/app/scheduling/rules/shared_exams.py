"""Canonical reference identities and registrations, independent of placement generation.

Match sharedCode: first matching link; inactive scoped links stop traversal;
a cycle falls back to the original code. Blank reference numbers stay blank.
"""
from pydantic import Field

from ..models import Identifier, NonNegativeInt, WireModel


class ReferenceExam(WireModel):
    code: str
    program: str = ""
    spo: str = ""
    format: str = "written"


class SharedMapping(WireModel):
    code: Identifier
    shared_code: Identifier
    source_program: str | None = None
    source_spo: str | None = None
    target_program: str | None = None
    target_spo: str | None = None


class SharedReference(WireModel):
    exams: list[ReferenceExam] = Field(default_factory=list)
    mappings: list[SharedMapping] = Field(default_factory=list)


class ResolutionRequest(WireModel):
    reference: SharedReference
    codes: list[str] = Field(default_factory=list)
    registrations: dict[str, NonNegativeInt] | None = None
    conflict_pairs: list[tuple[str, str]] = Field(default_factory=list)


def mapping_endpoints(mapping: SharedMapping, reference: SharedReference):
    def find(code, program, spo):
        return next((e for e in reference.exams if e.code == code
                     and (not program or e.program == program) and (not spo or e.spo == spo)), None)
    return (find(mapping.code, mapping.source_program, mapping.source_spo),
            find(mapping.shared_code, mapping.target_program, mapping.target_spo))


def is_active(mapping: SharedMapping, reference: SharedReference):
    scoped = mapping.source_program or mapping.source_spo or mapping.target_program or mapping.target_spo
    return not scoped or all(e is not None for e in mapping_endpoints(mapping, reference))


def active_mappings(reference: SharedReference):
    return [mapping for mapping in reference.mappings if is_active(mapping, reference)]


def shared_code(code: str, reference: SharedReference) -> str:
    if not code:
        return code
    visited, current = set(), code
    while current not in visited:
        visited.add(current)
        mapping = next((m for m in reference.mappings if m.code == current), None)
        if mapping is None or not is_active(mapping, reference):
            return current
        current = mapping.shared_code
    return code


def grouped_exams(reference: SharedReference):
    groups = {}
    for exam in reference.exams:
        if not exam.code or exam.format == "other":
            continue
        groups.setdefault(shared_code(exam.code, reference), []).append(exam)
    return groups


def registration_count(code: str, registrations, reference: SharedReference):
    if registrations is None:
        return None
    group = grouped_exams(reference).get(code)
    if group is None:
        return registrations.get(code)
    members = {exam.code for exam in group}
    if code not in members and code in registrations:
        return registrations[code]
    if any(member in registrations for member in members):
        return sum(registrations.get(member, 0) for member in members)
    return None


def registration_conflicts(pairs, reference: SharedReference):
    graph = {}
    for first, second in pairs:
        left, right = shared_code(first, reference), shared_code(second, reference)
        if left == right:
            continue
        graph.setdefault(left, set()).add(right)
        graph.setdefault(right, set()).add(left)
    return {code: sorted(others) for code, others in graph.items()}


def registration_issues(reference: SharedReference, codes):
    known = {e.code for e in reference.exams if e.code}
    mapped = {shared_code(e.code, reference) for e in reference.exams if e.code}
    return [code for code in codes if not code or (code not in known and code not in mapped)]


def resolve(request: ResolutionRequest):
    groups = grouped_exams(request.reference)
    targets = list(dict.fromkeys([*groups, *(shared_code(c, request.reference) for c in request.codes if c)]))
    return {
        "canonicalCodes": {code: shared_code(code, request.reference) for code in request.codes},
        "groups": {code: list(dict.fromkeys(e.code for e in members)) for code, members in groups.items()},
        "registrationCounts": {code: registration_count(code, request.registrations, request.reference) for code in targets},
        "registrationConflicts": registration_conflicts(request.conflict_pairs, request.reference),
        "unmatchedCodes": registration_issues(request.reference, request.codes),
    }
