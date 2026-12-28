"""Prepare cycle-specific events from reference records and persisted overrides."""
import re

from app.planning.schemas import StoredEvent
from ..rules.shared_exams import SharedReference, grouped_exams, registration_count, shared_code
from .models import GenerationNotice


def wire(value):
    return value.model_dump(mode="json", by_alias=True, exclude_none=True)


def input_notices(inputs, reference, previous=None):
    notices = []
    shared = SharedReference.model_validate(wire(reference))
    groups = grouped_exams(shared)
    for exam in reference.exams:
        if exam.format != "other" and not exam.code.strip():
            notices.append(GenerationNotice(code="MISSING_EXAM_NUMBER", severity="warning",
                           params=dict(title=exam.title, program=exam.program, spo=exam.spo)))
    decisions = wire(inputs).get("registrationDecisions", {})
    for code, count in (inputs.registrations or {}).items():
        canonical = shared_code(code, shared)
        if count > 0 and canonical not in groups and decisions.get(code, {}).get("included") is not False:
            # Non-written reference records are outside this scheduler's scope.
            if any(e.code == code and e.format == "other" for e in reference.exams):
                continue
            notices.append(GenerationNotice(code="UNMATCHED_REGISTRATION", severity="error",
                           params=dict(code=code, canonicalCode=canonical, students=count)))
    for event in previous.events if previous else []:
        if event.code not in groups and not event.excluded:
            locked = any(r.manual or r.time or r.room for r in event.sitting_rules.values())
            notices.append(GenerationNotice(code="ORPHANED_PREVIOUS_EVENT", severity="error" if locked else "warning", params=dict(code=event.code)))
    return notices


def prepare_events(inputs, reference, reference_revision, previous=None, previous_reference_revision=None):
    shared = SharedReference.model_validate(wire(reference))
    groups = {}
    for definition in reference.exams:
        if definition.format == "other" or not definition.code.strip():
            continue
        groups.setdefault(shared_code(definition.code, shared), []).append(definition)
    prior_events = {e.code: e for e in previous.events} if previous else {}
    decisions = wire(inputs).get("registrationDecisions", {})
    reference_changed = previous_reference_revision != reference_revision
    events = []
    for code, definitions in groups.items():
        definition = next((e for e in definitions if e.code == code), definitions[0])
        raw = wire(definition)
        prior = prior_events.get(code)
        old = wire(prior) if prior else {}
        registered = registration_count(code, inputs.registrations, shared)
        manual_count = prior is not None and prior.count_source == "Manual"
        estimate = max((e.estimate if e.estimate is not None else -1) for e in definitions)
        previous_estimate = prior.students if prior and prior.count_source == "Estimated" else None
        students = prior.students if manual_count else registered if registered is not None else previous_estimate if previous_estimate is not None else estimate if estimate >= 0 else None
        decision = decisions.get(code) if registered is not None else None
        tags = list(dict.fromkeys(tag for e in definitions for tag in (wire(e).get("tags") or [])))
        cohorts = [dict(program=e.program.strip().upper(), semester=e.semester.strip(),
                        compulsory=bool(re.search(r"\b(mandatory|compulsory|pflicht|pflichtmodul|pflichtmodule)\b", e.requirement, re.I)),
                        repeater=bool(re.search(r"\b(repeater|repeat|wiederholung)\b", e.requirement, re.I))) for e in definitions]
        keep_examiner = prior is not None and old.get("examinerEdited", not reference_changed)
        keep_duration = prior is not None and old.get("durationEdited", not reference_changed)
        payload = dict(
            code=code, title=definition.title, programs=list(dict.fromkeys(e.program for e in definitions)), cohorts=cohorts,
            examiner=prior.examiner if keep_examiner else definition.examiner or next((e.examiner for e in definitions if e.examiner), ""),
            secondExaminer=prior.second_examiner if prior and old.get("secondExaminerEdited") else raw.get("secondExaminer"),
            secondExaminerEdited=old.get("secondExaminerEdited"),
            duration=prior.duration if keep_duration else definition.duration,
            examinerEdited=old.get("examinerEdited", False), durationEdited=old.get("durationEdited", False),
            students=students, countSource="Manual" if manual_count else ("Historical" if inputs.registration_source and inputs.registration_source.historical else "Registered") if registered is not None else "Pending" if students is None else "Estimated",
            digital=definition.format == "digital", sittings=prior.sittings if prior else 1,
            excluded=not decision["included"] if decision else prior.excluded if prior and old.get("scopeEdited") else registered == 0,
            scopeEdited=old.get("scopeEdited"), sittingRules=old.get("sittingRules", {}),
            allowedRooms=old.get("allowedRooms", old.get("labRooms")), roomBatching=old.get("roomBatching", False),
        )
        if tags:
            payload["tags"] = tags
        events.append(StoredEvent.model_validate(payload))
    return events
