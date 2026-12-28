"""Business outcomes plus the same fixtures exercised by real TypeScript parity."""
from copy import deepcopy
from datetime import date

import pytest
from pydantic import ValidationError

from app.planning.schemas import CycleInputs, ReferenceData, StoredSnapshot, GenerateRequest
from app.scheduling.generator.candidates import exam_dates
from app.scheduling.generator.models import Budget, GenerationInputError, GenerationLimit
from app.scheduling.generator.proposal import generate_proposal, suggest_placements
from app.scheduling.validator import validate_placement

from .generator_parity_runner import load_cases

CASES = load_cases()
BY_ID = {c['id']: c for c in CASES}


def inputs(case):
    return (CycleInputs.model_validate(case['inputs']), ReferenceData.model_validate(case['reference']),
            case['referenceRevision'], StoredSnapshot.model_validate(case['previous']) if 'previous' in case else None,
            case.get('previous', {}).get('referenceRevision'))


def generated(name, **kwargs):
    return generate_proposal(*inputs(deepcopy(BY_ID[name])), **kwargs)


@pytest.mark.parametrize('case', CASES, ids=lambda c: c['id'])
def test_generation_is_deterministic_and_does_not_mutate_inputs(case):
    args = inputs(case)
    before = deepcopy(args)
    first = generate_proposal(*args)
    second = generate_proposal(*args)
    assert first == second
    assert args == before
    snapshot = first.snapshot
    assert len({(s.code, s.number) for s in snapshot.sittings}) == len(snapshot.sittings)
    if not first.pending and case['id'] not in {'manual-invalid-remains', 'invalid-lock-remains'}:
        assert first.validation.valid, first.validation


def test_fits_single_written_exam_and_uses_registered_attendance():
    result = generated('single-written')
    event, sitting = result.snapshot.events[0], result.snapshot.sittings[0]
    assert (event.students, event.count_source, event.sittings, event.room_batching) == (20, 'Registered', 1, False)
    assert (sitting.room, sitting.slot_id, sitting.date) == ('M1.02', 'first', date(2027, 1, 21))
    assert result.pending == [] and result.validation.valid


@pytest.mark.parametrize('name,count', [('written-batches', 3), ('digital-batches', 2), ('three-digital-labs', 1), ('uneven-aggregate-batches', 2)])
def test_chooses_minimum_feasible_batch_count_and_aggregate_seats(name, count):
    result = generated(name)
    event = result.snapshot.events[0]
    assert event.sittings == count and event.room_batching
    assert [s.number for s in result.snapshot.sittings] == list(range(1, count+1))
    seats = sum(r.capacity for s in result.snapshot.sittings for r in result.snapshot.rooms if r.code in s.rooms)
    assert seats >= event.students and result.validation.valid


@pytest.mark.parametrize('name,reason', [
    ('missing-duration', 'DURATION_MISSING'), ('no-written-room', 'NO_ELIGIBLE_ROOMS'),
    ('no-digital-lab', 'NO_ELIGIBLE_LABS'), ('slot-too-short', 'NO_FITTING_SLOT'),
    ('insufficient-seats', 'INSUFFICIENT_SEATS'), ('manual-unplaced', 'MANUAL_PLACEMENT_REQUIRED'),
])
def test_returns_structured_pending_reasons(name, reason):
    result = generated(name)
    assert result.pending[0].reason == reason
    assert result.pending[0].missing_sittings == [1]
    assert not result.validation.valid


def test_complete_but_invalid_manual_placement_stays_visible():
    result = generated('manual-invalid-remains')
    assert len(result.snapshot.sittings) == 1 and not result.pending
    assert not result.validation.valid
    assert 'UNAVAILABLE' in [i.code for i in result.validation.issues]


def test_manual_placement_occupies_resources_even_if_blocked():
    case = deepcopy(BY_ID['manual-invalid-remains'])
    case['reference']['exams'].append({**case['reference']['exams'][0], 'code':'B', 'program':'WI'})
    case['inputs']['registrations']['B'] = 20
    result = generate_proposal(*inputs(case))
    a = next(s for s in result.snapshot.sittings if s.code == 'A')
    b = next(s for s in result.snapshot.sittings if s.code == 'B')
    assert a.date != b.date


def test_shared_chain_is_one_event_with_all_members_and_no_self_conflict():
    result = generated('shared-chain')
    assert [(e.code, e.students, e.programs) for e in result.snapshot.events] == [('C', 45, ['IN','WI','TI'])]
    assert result.snapshot.registration_conflicts == {}
    assert len(result.snapshot.sittings) == 1


def test_excluded_nonwritten_and_blank_numbers_do_not_become_events():
    case = deepcopy(BY_ID['single-written'])
    template = case['reference']['exams'][0]
    case['reference']['exams'] += [{**template, 'code':'', 'title':'Unknown elective'}, {**template, 'code':'ORAL', 'format':'other'}]
    case['inputs']['registrations'].update({'ORAL':10, 'UNKNOWN':12})
    result = generate_proposal(*inputs(case))
    assert [e.code for e in result.snapshot.events] == ['A']
    assert [(n.code,n.severity) for n in result.snapshot.generation.notices] == [
        ('MISSING_EXAM_NUMBER','warning'), ('UNMATCHED_REGISTRATION','error')]
    assert case['reference']['exams'][1]['code'] == ''


def test_registration_decision_exam_does_not_create_reference_data():
    case = deepcopy(BY_ID['single-written'])
    case['inputs']['registrations']['UNKNOWN'] = 12
    case['inputs']['registrationDecisions'] = {'UNKNOWN': {'included': True, 'exam':case['reference']['exams'][0]}}
    result = generate_proposal(*inputs(case))
    assert [e.code for e in result.snapshot.events] == ['A']
    assert result.snapshot.generation.notices[0].code == 'UNMATCHED_REGISTRATION'
    case['inputs']['registrationDecisions']['UNKNOWN']['included'] = False
    assert not generate_proposal(*inputs(case)).snapshot.generation.notices


def test_removed_locked_event_requires_reference_before_regeneration():
    case = deepcopy(BY_ID['preserve-manual'])
    case['previous']['events'][0]['code'] = 'REMOVED'
    case['previous']['sittings'][0]['code'] = 'REMOVED'
    with pytest.raises(GenerationInputError) as error:
        generate_proposal(*inputs(case))
    assert error.value.notices[0].code == 'ORPHANED_PREVIOUS_EVENT'
    assert case['previous']['sittings'][0]['code'] == 'REMOVED'


def test_suggestions_are_distinct_dates_respect_preference_and_do_not_mutate():
    result = generated('single-written')
    snapshot = result.snapshot
    before = snapshot.model_copy(deep=True)
    suggestions = suggest_placements(snapshot, snapshot.events[0], 1)
    assert [s.date for s in suggestions] == [date(2027,1,21),date(2027,1,22)]
    assert all(validate_placement(snapshot, s).valid for s in suggestions)
    assert len(suggest_placements(snapshot, snapshot.events[0], 1, date(2027,1,22))) == 1
    assert snapshot == before
    manual = generated('preserve-manual').snapshot
    assert suggest_placements(manual,manual.events[0],1) == []


def test_search_budget_raises_without_partial_result():
    with pytest.raises(GenerationLimit):
        generated('written-batches', budget=Budget(limit=1))


def test_locks_with_unknown_slot_are_review_work_not_crashes():
    case = deepcopy(BY_ID['preserve-manual'])
    case['previous']['sittings'][0]['slotId'] = 'removed'
    result = generate_proposal(*inputs(case))
    assert result.snapshot.sittings[0].slot_id == 'removed'
    assert not result.validation.valid


def test_enabled_dates_use_javascript_weekday_convention():
    constraints = inputs(BY_ID['single-written'])[0].constraints
    assert exam_dates(constraints) == [date(2027,1,21),date(2027,1,22)]


@pytest.mark.parametrize('body', [dict(previousProposalId='source'), dict(expectedPreviousEditRevision=0), dict(draft={})])
def test_generate_request_guards_source_and_rejects_snapshot_injection(body):
    with pytest.raises(ValidationError):
        GenerateRequest.model_validate(dict(expectedCycleRevision=0,expectedReferenceRevision=1,**body))


@pytest.mark.parametrize('field,value', [('registrationDecisions','broken'), ('registrationDecisions',{'A':{'included':'maybe'}})])
def test_invalid_generation_inputs_fail_contract_validation(field,value):
    case = deepcopy(BY_ID['single-written']['inputs']);case[field] = value
    with pytest.raises(ValidationError):
        CycleInputs.model_validate(case)
