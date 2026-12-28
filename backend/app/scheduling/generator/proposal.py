"""Pure deterministic greedy generation, retention, repair and daily-load balancing."""
from dataclasses import dataclass

from app.planning.schemas import StoredSnapshot
from ..rules.context import batched, minutes, programs
from ..rules.shared_exams import SharedReference, registration_conflicts
from ..validator import validate_snapshot
from .batching import plan_exam_sittings, suggest_room_sittings
from .candidates import attendance, candidates, capacity, eligible_rooms, exam_dates, valid
from .events import input_notices, prepare_events, wire
from .models import Budget, GenerationInfo, GenerationInputError, PendingExam


@dataclass
class Generated:
    snapshot: StoredSnapshot
    evaluations: int

    @property
    def validation(self):
        return validate_snapshot(self.snapshot)

    @property
    def pending(self):
        return pending_exams(self.snapshot)


def programme_days(snapshot):
    events = {e.code: e for e in snapshot.events if not e.excluded}
    days = {}
    for sitting in snapshot.sittings:
        event = events.get(sitting.code)
        if event is None:
            continue
        for program in programs(event):
            days.setdefault(sitting.date, {}).setdefault(program, set()).add(event.code)
    return days


def daily_penalty(days, target, event, day):
    total = 0
    for program in programs(event):
        exams = days.get(day, {}).get(program, set())
        if event.code not in exams:
            total += max(0, len(exams) + 1 - target) - max(0, len(exams) - target)
    return total


def suggest_placements(snapshot, event, number, preferred_date=None, preferred_slot=None, preferred_room=None, rebalance=False, budget=None):
    budget = budget or Budget()
    rule = event.sitting_rules.get(number)
    if rule and rule.manual:
        return []
    dates = [d for d in exam_dates(snapshot.constraints) if not preferred_date or rebalance or d >= preferred_date]
    reduced = snapshot.model_copy(update=dict(sittings=[s for s in snapshot.sittings if (s.code, s.number) != (event.code, number)]))
    days = programme_days(reduced)
    penalty = lambda day: daily_penalty(days, snapshot.constraints.daily_programme_target, event, day)
    if rebalance and preferred_date:
        dates = [d for d in sorted(dates, key=penalty) if penalty(d) < penalty(preferred_date)]
    suggestions = []
    for candidate in candidates(snapshot, event, number, dates, preferred_room, preferred_slot):
        if any(s.date == candidate.date for s in suggestions):
            continue
        if valid(snapshot, candidate, budget):
            suggestions.append(candidate)
            if len(suggestions) == 2:
                break
    return suggestions


def unscheduled_reason(snapshot, event):
    if not event.duration:
        return "DURATION_MISSING"
    rooms = eligible_rooms(snapshot, event)
    if not rooms:
        return "NO_ELIGIBLE_LABS" if event.digital else "NO_ELIGIBLE_ROOMS"
    slots = [s for s in snapshot.constraints.slots if minutes(s.end) - minutes(s.start) >= event.duration]
    if not slots:
        return "NO_FITTING_SLOT"
    if event.students is not None:
        seats = sum(sorted([r.capacity for r in rooms], reverse=True)[:3])
        if event.students > seats * min(20, len(slots)):
            return "INSUFFICIENT_SEATS"
    placed = {s.number for s in snapshot.sittings if s.code == event.code}
    if any(n not in placed and rule.manual for n, rule in event.sitting_rules.items()):
        return "MANUAL_PLACEMENT_REQUIRED"
    return "CONSTRAINT_CONFLICT"


def pending_exams(snapshot):
    result = []
    for event in snapshot.events:
        if event.excluded:
            continue
        placed = {s.number for s in snapshot.sittings if s.code == event.code}
        missing = [n for n in range(1, event.sittings + 1) if n not in placed]
        if missing:
            result.append(PendingExam(code=event.code, missing_sittings=missing, reason=unscheduled_reason(snapshot, event)))
    return result


def generate_proposal(inputs, reference, reference_revision, previous=None, previous_reference_revision=None, budget=None):
    budget = budget or Budget()
    notices = input_notices(inputs, reference, previous)
    orphaned_locks = [n for n in notices if n.code == "ORPHANED_PREVIOUS_EVENT" and n.severity == "error"]
    if orphaned_locks:
        raise GenerationInputError(orphaned_locks)
    events = prepare_events(inputs, reference, reference_revision, previous, previous_reference_revision)
    shared = SharedReference.model_validate(wire(reference))
    snapshot = StoredSnapshot(
        constraints=inputs.constraints.model_copy(deep=True), rooms=[r.model_copy(deep=True) for r in reference.rooms],
        events=events, sittings=[], registration_source=inputs.registration_source,
        registration_conflicts=registration_conflicts(inputs.registration_conflicts, shared),
        generation=GenerationInfo(notices=notices),
    )
    dates = exam_dates(snapshot.constraints)
    old_sittings = previous.sittings if previous else []
    def rule(event, number):
        return event.sitting_rules.get(number)

    def current_event(sitting):
        return next((e for e in events if e.code == sitting.code and not e.excluded and sitting.number <= e.sittings), None)

    def first_valid(choices):
        return next((s for s in choices if valid(snapshot, s, budget)), None)

    # Manual placements occupy resources even when new inputs make them invalid.
    for saved in old_sittings:
        event = current_event(saved)
        if event and rule(event, saved.number) and rule(event, saved.number).manual:
            snapshot.sittings.append(saved.model_copy(deep=True))
    pending = []
    for event in events:
        if event.excluded or event.duration <= 0:
            continue
        for number in range(1, event.sittings + 1):
            lock = rule(event, number)
            if lock and lock.manual:
                continue
            priority = int(bool(lock and lock.time)) + int(bool(lock and lock.time and lock.time.kind == "slot")) + int(bool(lock and lock.room))
            pending.append((event, number, priority))
    pending.sort(key=lambda item: (-item[2], -attendance(item[0], item[1])))
    for event, number, priority in pending:
        if priority <= 0:
            continue
        saved = next((s for s in old_sittings if (s.code, s.number) == (event.code, number)), None)
        if saved and valid(snapshot, saved, budget):
            snapshot.sittings.append(saved.model_copy(deep=True))
            continue
        historical_room = next((h.get("room") for h in reversed(reference.history) if h.get("code") == event.code), None)
        placement = first_valid(candidates(snapshot, event, number, dates, saved.room if saved else historical_room, saved.slot_id if saved else None))
        if placement:
            snapshot.sittings.append(placement)
        elif saved:
            snapshot.sittings.append(saved.model_copy(deep=True))
    for saved in old_sittings:
        entry = next((x for x in pending if (x[0].code, x[1]) == (saved.code, saved.number)), None)
        if entry and entry[2] == 0 and not batched(entry[0]) and valid(snapshot, saved, budget):
            snapshot.sittings.append(saved.model_copy(deep=True))
    for event in sorted([e for e in events if not e.excluded and e.duration > 0], key=lambda e: -(e.students or 0)):
        retained = [s for s in snapshot.sittings if s.code == event.code]
        if len(retained) == event.sittings and all(valid(snapshot, s, budget) for s in retained):
            continue
        days = programme_days(snapshot)
        ordered = sorted(dates, key=lambda day: daily_penalty(days, snapshot.constraints.daily_programme_target, event, day))
        fixed = [s for s in snapshot.sittings if s.code != event.code or
                 (rule(event, s.number) and (rule(event, s.number).manual or rule(event, s.number).time or rule(event, s.number).room))]
        trial = snapshot.model_copy(update=dict(sittings=fixed))
        placements = plan_exam_sittings(trial, event, ordered, budget)
        if placements:
            event.sittings = len(placements)
            event.room_batching = event.room_batching or len(placements) > 1 or any(len(s.rooms) > 1 for s in placements)
            snapshot.sittings = [s for s in fixed if s.code != event.code] + placements
    # An entire exam moves only when doing so reduces daily programme overload.
    for event in events:
        current = [s for s in snapshot.sittings if s.code == event.code]
        source = current[0].date if current else None
        if source is None or event.excluded or len(current) != event.sittings or any(
            s.date != source or (rule(event, s.number) and (rule(event, s.number).manual or rule(event, s.number).time)) for s in current
        ):
            continue
        saved = snapshot.sittings
        remaining = [s for s in saved if s.code != event.code]
        days = programme_days(snapshot.model_copy(update=dict(sittings=remaining)))
        penalty = lambda day: daily_penalty(days, snapshot.constraints.daily_programme_target, event, day)
        current_penalty = penalty(source)
        if not current_penalty:
            continue
        for day in sorted(dates, key=penalty):
            if penalty(day) >= current_penalty:
                break
            if batched(event):
                placements = suggest_room_sittings(snapshot.model_copy(update=dict(sittings=remaining)), event, [day], budget)
                if placements:
                    snapshot.sittings = remaining + placements
                    break
                continue
            snapshot.sittings = remaining[:]
            for sitting in sorted(current, key=lambda s: s.number):
                candidate = first_valid(candidates(snapshot, event, sitting.number, [day], sitting.room, sitting.slot_id))
                if candidate is None:
                    break
                snapshot.sittings.append(candidate)
            if len(snapshot.sittings) == len(saved):
                break
            snapshot.sittings = saved
    return Generated(snapshot=snapshot, evaluations=budget.evaluations)
