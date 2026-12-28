"""Ordered dates, rooms and placement candidates. Validation stays in rules/."""
from datetime import timedelta
from itertools import combinations

from ..models import Sitting
from ..rules.context import adjacent_rooms, batched, minutes
from ..validator import validate_placement
from .models import Budget


def exam_dates(constraints):
    dates = set()
    for period in constraints.periods:
        for offset in range((period.end - period.start).days + 1):
            day = period.start + timedelta(days=offset)
            if (day.weekday() + 1) % 7 in constraints.weekdays:
                dates.add(day)
    return sorted(dates)


def eligible_rooms(snapshot, event):
    allowed = event.allowed_rooms if event.allowed_rooms is not None else event.lab_rooms
    return [r for r in snapshot.rooms if r.digital == event.digital and (allowed is None or r.code in allowed)]


def attendance(event, number):
    return (event.students or 0) // event.sittings + int(number <= (event.students or 0) % event.sittings)


def capacity(snapshot, sitting):
    return sum(r.capacity for r in snapshot.rooms if r.code in sitting.rooms)


def room_choices(snapshot, event, number, size, preferred_room=None):
    required = 1 if batched(event) else attendance(event, number)
    rule = event.sitting_rules.get(number)
    fixed = rule.room if rule else None
    rooms = sorted([r for r in eligible_rooms(snapshot, event) if not fixed or r.code == fixed],
                   key=lambda r: (r.code != preferred_room, r.capacity, r.code))
    if size > 1 and (fixed or not required):
        return
    if size == 3 and not batched(event):
        return
    for selected in combinations(rooms, size):
        if size == 2 and not batched(event) and not adjacent_rooms(selected[0].code, selected[1].code):
            continue
        if size < 3 and sum(r.capacity for r in selected) < required:
            continue
        yield dict(zip(("room", "secondRoom", "thirdRoom"), (r.code for r in selected)))


def candidates(snapshot, event, number, dates, preferred_room=None, preferred_slot=None):
    rule = event.sitting_rules.get(number)
    allowed = [d for d in dates if not rule or not rule.time or d == rule.time.date]
    slots = sorted([s for s in snapshot.constraints.slots if not rule or not rule.time or rule.time.kind != "slot" or s.id == rule.time.slot_id],
                   key=lambda s: (s.id != preferred_slot, s.start))
    for day in allowed:
        for size in (1, 2, 3):
            for slot in slots:
                for rooms in room_choices(snapshot, event, number, size, preferred_room):
                    yield Sitting.model_validate(dict(code=event.code, number=number, date=day, slotId=slot.id, **rooms))


def valid(snapshot, candidate, budget: Budget):
    budget.tick()
    return validate_placement(snapshot, candidate).valid
