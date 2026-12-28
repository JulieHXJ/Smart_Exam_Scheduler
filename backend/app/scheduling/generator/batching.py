"""Bounded same-day sequence search and aggregate room-seat allocation."""
from functools import lru_cache
from math import ceil

from ..rules.context import batched, minutes
from .candidates import candidates, capacity, eligible_rooms, exam_dates, valid
from .models import Budget


def suggest_room_sittings(snapshot, event, dates=None, budget=None):
    budget = budget or Budget()
    if not batched(event) or not eligible_rooms(snapshot, event) or event.duration <= 0 or not 1 <= event.sittings <= 20:
        return []
    dates = exam_dates(snapshot.constraints) if dates is None else dates
    enabled = set(exam_dates(snapshot.constraints))
    starts = {s.id: minutes(s.start) for s in snapshot.constraints.slots}
    retained = [s for s in snapshot.sittings if s.code == event.code and s.number <= event.sittings]
    fixed = {s.number: s for s in retained}
    for day in dates:
        if day not in enabled or any(s.date != day or not valid(snapshot, s, budget) for s in retained):
            continue
        per_sitting = []
        for number in range(1, event.sittings + 1):
            if number in fixed:
                per_sitting.append([fixed[number]])
                continue
            rule = event.sitting_rules.get(number)
            if rule and rule.manual:
                per_sitting.append([])
                continue
            choices = {}
            for candidate in candidates(snapshot, event, number, [day]):
                if not valid(snapshot, candidate, budget):
                    continue
                current = choices.get(candidate.slot_id)
                if current is None or capacity(snapshot, candidate) > capacity(snapshot, current):
                    choices[candidate.slot_id] = candidate
            per_sitting.append(sorted(choices.values(), key=lambda s: starts[s.slot_id]))

        @lru_cache(maxsize=None)
        def best(index, earliest):
            if index == len(per_sitting):
                return (0, ())
            result = None
            for candidate in per_sitting[index]:
                start = starts[candidate.slot_id]
                if start < earliest:
                    continue
                rest = best(index + 1, start + event.duration + 15)
                if rest is None:
                    continue
                seats = capacity(snapshot, candidate) + rest[0]
                if result is None or seats > result[0]:
                    result = (seats, (candidate, *rest[1]))
            return result

        result = best(0, 0)
        required = event.students if event.students is not None else 1
        if result is None or result[0] < required:
            continue
        seats = result[0]
        trimmed = []
        for sitting in reversed(result[1]):
            if sitting.number in fixed:
                trimmed.append(sitting)
                continue
            codes = sitting.rooms[:]
            for code in codes[:]:
                room_capacity = next((r.capacity for r in snapshot.rooms if r.code == code), 0)
                if len(codes) < 2 or seats - room_capacity < required:
                    continue
                codes.remove(code)
                seats -= room_capacity
            trimmed.append(sitting.model_copy(update=dict(room=codes[0], second_room=codes[1] if len(codes) > 1 else None,
                                                          third_room=codes[2] if len(codes) > 2 else None)))
        return list(reversed(trimmed))
    return []


def plan_exam_sittings(snapshot, event, dates=None, budget=None):
    budget = budget or Budget()
    retained = [s.number for s in snapshot.sittings if s.code == event.code]
    locked = [number for number, rule in event.sitting_rules.items() if rule.manual or rule.time or rule.room]
    minimum = max([1, *retained, *locked])
    maximum = min(20, len(snapshot.constraints.slots))
    single_capacity = sum(sorted([r.capacity for r in eligible_rooms(snapshot, event)], reverse=True)[:3])
    if not single_capacity:
        return []
    feasible = max(minimum, ceil((event.students if event.students is not None else 1) / single_capacity))
    for count in range(feasible, maximum + 1):
        trial = event.model_copy(update=dict(sittings=count, room_batching=True))
        proposal = snapshot.model_copy(update=dict(events=[trial if e.code == event.code else e for e in snapshot.events]))
        placements = suggest_room_sittings(proposal, trial, dates, budget)
        if placements:
            return placements
    return []
