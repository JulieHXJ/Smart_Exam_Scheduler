from dataclasses import dataclass, field
import re

from ..models import ExamEvent, ProposalSnapshot, Room, Sitting, TimeSlot, ValidationIssue


def minutes(clock: str) -> int:
    hours, minute = map(int, clock.split(":"))
    return hours * 60 + minute


def adjacent_rooms(first: str, second: str) -> bool:
    pattern = r"([A-Z]+)([0-9])\.([0-9]+)"
    left, right = re.fullmatch(pattern, first.strip(), re.I), re.fullmatch(pattern, second.strip(), re.I)
    return bool(left and right and left[1].upper() == right[1].upper()
                and left[2] == right[2] and abs(int(left[3]) - int(right[3])) == 1)


def examiners(event: ExamEvent) -> set[str]:
    return {name.strip().lower() for name in (event.examiner, event.second_examiner) if name and name.strip()}


def programs(event: ExamEvent) -> set[str]:
    return {name.strip().upper() for name in event.programs if name.strip()}


def batched(event: ExamEvent) -> bool:
    return event.digital or event.room_batching


@dataclass
class Context:
    snapshot: ProposalSnapshot
    issues: list[ValidationIssue] = field(default_factory=list)
    usable: list[Sitting] = field(default_factory=list)
    groups: dict[str, list[Sitting]] = field(default_factory=dict)
    rooms: dict[str, Room] = field(init=False)
    events: dict[str, ExamEvent] = field(init=False)
    slots: dict[str, TimeSlot] = field(init=False)

    def __post_init__(self):
        self.rooms = {r.code: r for r in self.snapshot.rooms}
        self.events = {e.code: e for e in self.snapshot.events}
        self.slots = {s.id: s for s in self.snapshot.constraints.slots}

    def add(self, code, reason, sittings=(), severity="error", **params):
        self.issues.append(ValidationIssue(code=code, reason=reason, severity=severity,
                                          sitting_keys=[s.key for s in sittings], params=params))

    def capacity(self, sitting: Sitting) -> int:
        return sum(self.rooms[r].capacity for r in sitting.rooms if r in self.rooms)


@dataclass
class Pair:
    context: Context
    left: Sitting
    right: Sitting

    @property
    def sittings(self):
        return [self.left, self.right]

    @property
    def event(self):
        return self.context.events[self.left.code]

    @property
    def other(self):
        return self.context.events[self.right.code]

    @property
    def same_day(self):
        return self.left.date == self.right.date

    @property
    def same_exam(self):
        return self.left.code == self.right.code

    @property
    def start(self):
        return minutes(self.context.slots[self.left.slot_id].start)

    @property
    def other_start(self):
        return minutes(self.context.slots[self.right.slot_id].start)

    @property
    def end(self):
        return self.start + self.event.duration

    @property
    def other_end(self):
        return self.other_start + self.other.duration

    @property
    def overlap(self):
        return self.same_day and self.start < self.other_end and self.other_start < self.end

    @property
    def gap(self):
        return max(self.start, self.other_start) - min(self.end, self.other_end)

    @property
    def matching_compulsory(self):
        return [(a, b) for a in self.event.cohorts for b in self.other.cohorts
                if a.compulsory and b.compulsory and a.program.strip()
                and a.program.strip().upper() == b.program.strip().upper()]
