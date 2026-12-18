"""Pure validation of a complete proposal snapshot. No store or database access."""
import re
from itertools import combinations

from .models import ExamEvent, ProposalSnapshot, Sitting, ValidationIssue, ValidationResult


def minutes(clock: str) -> int:
    hours, minute = map(int, clock.split(":"))
    return hours * 60 + minute


def adjacent_rooms(first: str, second: str) -> bool:
    pattern = r"([A-Z]+)([0-9])\.([0-9]+)"
    left = re.fullmatch(pattern, first.strip(), re.I)
    right = re.fullmatch(pattern, second.strip(), re.I)
    return bool(left and right and left[1].upper() == right[1].upper()
                and left[2] == right[2] and abs(int(left[3]) - int(right[3])) == 1)


def examiners(event: ExamEvent) -> set[str]:
    return {name.strip().lower() for name in (event.examiner, event.second_examiner)
            if name and name.strip()}


def programs(event: ExamEvent) -> set[str]:
    return {name.strip().upper() for name in event.programs if name.strip()}


def batched(event: ExamEvent) -> bool:
    return event.digital or event.room_batching


def validate_snapshot(snapshot: ProposalSnapshot) -> ValidationResult:
    issues: list[ValidationIssue] = []
    rooms = {r.code: r for r in snapshot.rooms}
    events = {e.code: e for e in snapshot.events}
    slots = {s.id: s for s in snapshot.constraints.slots}
    groups: dict[str, list[Sitting]] = {}
    usable: list[Sitting] = []

    def add(code, reason, sittings=(), **params):
        issues.append(ValidationIssue(code=code, reason=reason,
                                      sitting_keys=[s.key for s in sittings], params=params))

    def capacity(sitting: Sitting) -> int:
        return sum(rooms[r].capacity for r in sitting.rooms if r in rooms)

    # Referential issues are domain results, not HTTP errors. Duplicate identities,
    # malformed dates/times and impossible configuration shapes are schema errors.
    for block in snapshot.constraints.blocks:
        if block.slot_id and block.slot_id not in slots:
            add("UNKNOWN_REFERENCE", "block_slot", blockId=block.id, slotId=block.slot_id)
        if block.kind == "room" and block.target not in rooms:
            add("UNKNOWN_REFERENCE", "block_room", blockId=block.id, room=block.target)
    for source, targets in snapshot.registration_conflicts.items():
        for code in sorted({source, *targets} - events.keys()):
            add("UNKNOWN_REFERENCE", "registration_event", eventCode=code, sourceCode=source)
    for event in snapshot.events:
        allowed = event.allowed_rooms if event.allowed_rooms is not None else event.lab_rooms
        for room in sorted(set(allowed or []) - rooms.keys()):
            add("UNKNOWN_REFERENCE", "allowed_room", eventCode=event.code, room=room)
        for number, rule in event.sitting_rules.items():
            if number > event.sittings:
                add("INVALID_SITTING", "rule_number", eventCode=event.code, number=number)
            if rule.room and rule.room not in rooms:
                add("UNKNOWN_REFERENCE", "fixed_room", eventCode=event.code, room=rule.room)
            if rule.time and rule.time.kind == "slot" and rule.time.slot_id not in slots:
                add("UNKNOWN_REFERENCE", "fixed_slot", eventCode=event.code, slotId=rule.time.slot_id)

    for sitting in snapshot.sittings:
        event = events.get(sitting.code)
        slot = slots.get(sitting.slot_id)
        invalid = False
        if event is None:
            add("UNKNOWN_REFERENCE", "exam", [sitting], eventCode=sitting.code)
            invalid = True
        if slot is None:
            add("UNKNOWN_REFERENCE", "slot", [sitting], slotId=sitting.slot_id)
            invalid = True
        unknown = sorted(set(sitting.rooms) - rooms.keys())
        if unknown:
            add("UNKNOWN_REFERENCE", "room", [sitting], rooms=unknown)
            invalid = True
        if not sitting.room or len(set(sitting.rooms)) != len(sitting.rooms):
            add("INVALID_SITTING", "distinct_rooms", [sitting])
            invalid = True
        if event and event.excluded:
            add("EXCLUDED_EXAM", "scheduled", [sitting])
            invalid = True
        if event and sitting.number > event.sittings:
            add("INVALID_SITTING", "number", [sitting], expected=event.sittings)
            invalid = True
        if invalid:
            continue
        # All references exist, and the sitting belongs to an active event.
        assert event is not None and slot is not None
        usable.append(sitting)
        groups.setdefault(event.code, []).append(sitting)
        selected = [rooms[r] for r in sitting.rooms]
        rule = event.sitting_rules.get(sitting.number)
        if rule:
            if rule.time and sitting.date != rule.time.date:
                add("FIXED_DATE", "date", [sitting], expected=rule.time.date.isoformat())
            if rule.time and rule.time.kind == "slot" and (
                sitting.slot_id != rule.time.slot_id or slot.start != rule.time.start or slot.end != rule.time.end
            ):
                add("FIXED_SLOT", "template", [sitting], slotId=rule.time.slot_id)
            if rule.manual_slot and (slot.start != rule.manual_slot.start or slot.end != rule.manual_slot.end):
                add("MANUAL_SLOT", "template_changed", [sitting])
            if rule.room and (sitting.room != rule.room or len(sitting.rooms) > 1):
                add("FIXED_ROOM", "room", [sitting], expected=rule.room)
        if not batched(event):
            if len(selected) > 2:
                add("ROOM_COUNT", "written", [sitting], maximum=2)
            if len(selected) == 2 and not adjacent_rooms(*sitting.rooms):
                add("ROOM_ADJACENCY", "same_floor", [sitting], rooms=sitting.rooms)
        constraints = snapshot.constraints
        if not (any(p.start <= sitting.date <= p.end for p in constraints.periods)
                and (sitting.date.weekday() + 1) % 7 in constraints.weekdays):
            add("EXAM_DATE", "disabled", [sitting], date=sitting.date.isoformat())
        if event.duration == 0:
            add("DURATION", "missing", [sitting])
        if minutes(slot.end) - minutes(slot.start) < event.duration:
            add("SLOT_DURATION", "too_short", [sitting], duration=event.duration)
        allowed = event.allowed_rooms if event.allowed_rooms is not None else event.lab_rooms
        if batched(event) and allowed is not None and any(r not in allowed for r in sitting.rooms):
            add("ALLOWED_ROOM", "room", [sitting], allowedRooms=allowed)
        if not batched(event) and event.students is not None:
            required = event.students // event.sittings + int(sitting.number <= event.students % event.sittings)
            if capacity(sitting) < required:
                add("CAPACITY", "sitting", [sitting], required=required, available=capacity(sitting))
        if any(room.digital != event.digital for room in selected):
            add("H11" if event.digital else "H08", "room_type", [sitting], rooms=sitting.rooms)
        for block in constraints.blocks:
            if block.date != sitting.date or (block.slot_id and block.slot_id != sitting.slot_id):
                continue
            if (block.kind == "date" or (block.kind == "room" and block.target in sitting.rooms)
                    or (block.kind == "examiner" and block.target.strip().lower() in examiners(event))):
                add("H03" if block.kind == "examiner" else "UNAVAILABLE", block.kind,
                    [sitting], blockId=block.id, target=block.target)

    for event in snapshot.events:
        if event.excluded:
            continue
        scheduled = groups.get(event.code, [])
        placed = {s.number for s in scheduled}
        for number in range(1, event.sittings + 1):
            if number not in placed:
                add("UNSCHEDULED_SITTING", "missing", eventCode=event.code, number=number)
        if batched(event) and event.students is not None and len(scheduled) == event.sittings:
            available = sum(capacity(s) for s in scheduled)
            if available < event.students:
                add("CAPACITY", "exam_total", scheduled, required=event.students, available=available)

    # Each pair is evaluated once; both sitting keys identify the affected UI rows.
    for left, right in combinations(usable, 2):
        event, other = events[left.code], events[right.code]
        pair = [left, right]
        if left.code == right.code and left.date != right.date:
            add("H10" if event.digital else "H06", "same_day", pair)
        if left.date != right.date:
            continue
        start, other_start = minutes(slots[left.slot_id].start), minutes(slots[right.slot_id].start)
        end, other_end = start + event.duration, other_start + other.duration
        overlap = start < other_end and other_start < end
        gap = max(start, other_start) - min(end, other_end)
        shared_rooms = sorted(set(left.rooms) & set(right.rooms))
        if overlap and shared_rooms:
            add("H07", "room_overlap", pair, rooms=shared_rooms)
        shared_examiners = sorted(examiners(event) & examiners(other))
        if overlap and shared_examiners:
            add("H03", "examiner_overlap", pair, examiners=shared_examiners)
        if left.code == right.code:
            earlier, later = sorted(pair, key=lambda s: s.number)
            actual = minutes(slots[later.slot_id].start) - minutes(slots[earlier.slot_id].start)
            expected = (later.number - earlier.number) * (event.duration + 15)
            invalid_gap = actual < expected if batched(event) else actual != expected
            if invalid_gap:
                add("H10" if event.digital else "H06", "sitting_gap", pair,
                    minimum=batched(event), expected=expected, actual=actual)
            continue
        # Treat student conflict pairs as undirected, including one-sided imports.
        if overlap and (right.code in snapshot.registration_conflicts.get(left.code, [])
                        or left.code in snapshot.registration_conflicts.get(right.code, [])):
            add("H20", "student_overlap", pair,
                historical=bool(snapshot.registration_source and snapshot.registration_source.historical))
        shared_programs = sorted(programs(event) & programs(other))
        if shared_programs and gap < 30:
            add("H16", "programme_gap", pair, programs=shared_programs, minimum=30, actual=gap)
        matching = [(a, b) for a in event.cohorts for b in other.cohorts
                    if a.compulsory and b.compulsory and a.program.strip()
                    and a.program.strip().upper() == b.program.strip().upper()]
        if overlap and matching:
            add("H02", "compulsory_overlap", pair)
        if any(not a.repeater and not b.repeater and a.semester.strip()
               and a.semester.strip() == b.semester.strip() for a, b in matching):
            add("H15", "cohort_day", pair)

    return ValidationResult(valid=not issues, issues=issues)
