"""Wire names match workspace/model.ts; unrelated UI metadata is ignored."""
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

Identifier = Annotated[str, Field(min_length=1)]
Clock = Annotated[str, Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
PositiveInt = Annotated[int, Field(gt=0, strict=True)]
NonNegativeInt = Annotated[int, Field(ge=0, strict=True)]


class WireModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class TimeRange(WireModel):
    start: Clock
    end: Clock

    @model_validator(mode="after")
    def ordered(self):
        if self.end <= self.start:
            raise ValueError("end must be after start")
        return self


class TimeSlot(TimeRange):
    id: Identifier


class Period(WireModel):
    start: date
    end: date

    @model_validator(mode="after")
    def ordered(self):
        if not 0 <= (self.end - self.start).days <= 120:
            raise ValueError("period must span between 0 and 120 days")
        return self


class ConstraintBlock(WireModel):
    id: Identifier
    date: date
    slot_id: str = ""  # empty means the whole day
    kind: Literal["date", "room", "examiner"]
    target: str = ""
    reason: str | None = None

    @model_validator(mode="after")
    def targeted(self):
        if self.kind != "date" and not self.target.strip():
            raise ValueError("room and examiner blocks require a target")
        return self


class Constraints(WireModel):
    periods: list[Period] = Field(min_length=1)
    weekdays: list[Annotated[int, Field(ge=0, le=6, strict=True)]] = Field(min_length=1)
    slots: list[TimeSlot] = Field(min_length=1)
    blocks: list[ConstraintBlock] = Field(default_factory=list)
    daily_programme_target: PositiveInt = 2

    @model_validator(mode="after")
    def unambiguous(self):
        for items in (self.slots, self.blocks):
            if len({item.id for item in items}) != len(items):
                raise ValueError("duplicate slot or block ID")
        periods = sorted(self.periods, key=lambda p: p.start)
        if any(b.start <= a.end for a, b in zip(periods, periods[1:])):
            raise ValueError("examination periods must not overlap")
        slots = sorted(self.slots, key=lambda s: s.start)
        if any(b.start < a.end for a, b in zip(slots, slots[1:])):
            raise ValueError("time slot templates must not overlap")
        # JS weekdays: Sunday=0; Python weekdays: Monday=0.
        if not any((p.start.weekday() + offset + 1) % 7 in self.weekdays
                   for p in periods for offset in range((p.end - p.start).days + 1)):
            raise ValueError("no enabled examination date")
        return self


class Room(WireModel):
    code: Identifier
    name: str = ""
    capacity: NonNegativeInt
    equipment: str = ""
    digital: bool


class ExamCohort(WireModel):
    program: str
    semester: str
    compulsory: bool
    repeater: bool


class DateLock(WireModel):
    kind: Literal["date"]
    date: date


class SlotLock(TimeRange):
    kind: Literal["slot"]
    date: date
    slot_id: Identifier


class SittingRule(WireModel):
    time: Annotated[DateLock | SlotLock, Field(discriminator="kind")] | None = None
    room: str | None = None
    manual: bool = False
    manual_slot: TimeRange | None = None


class ExamEvent(WireModel):
    # This is the snapshot identity, not a requirement for an exam number in an import.
    code: Identifier
    title: str = ""
    programs: list[str] = Field(default_factory=list)
    cohorts: list[ExamCohort] = Field(default_factory=list)
    examiner: str = ""
    second_examiner: str | None = None
    duration: NonNegativeInt
    students: NonNegativeInt | None
    count_source: Literal["Registered", "Historical", "Estimated", "Pending", "Manual"] = "Pending"
    digital: bool
    sittings: PositiveInt
    excluded: bool
    sitting_rules: dict[Annotated[int, Field(gt=0)], SittingRule] = Field(default_factory=dict)
    lab_rooms: list[str] | None = None
    allowed_rooms: list[str] | None = None
    room_batching: bool = False


class Sitting(WireModel):
    code: Identifier
    number: PositiveInt
    date: date
    slot_id: Identifier
    room: str
    second_room: str | None = None
    third_room: str | None = None

    @property
    def key(self) -> str:
        return f"{self.code}:{self.number}"

    @property
    def rooms(self) -> list[str]:
        return [r for r in (self.room, self.second_room, self.third_room) if r]


class RegistrationSource(WireModel):
    historical: bool
    term: str | None = None


class ProposalSnapshot(WireModel):
    constraints: Constraints
    rooms: list[Room]
    events: list[ExamEvent]
    sittings: list[Sitting]
    registration_conflicts: dict[str, list[str]] = Field(default_factory=dict)
    registration_source: RegistrationSource | None = None

    @model_validator(mode="after")
    def unique_identities(self):
        for items in (self.rooms, self.events):
            if len({item.code for item in items}) != len(items):
                raise ValueError("duplicate room or event code")
        keys = [(s.code, s.number) for s in self.sittings]
        if len(set(keys)) != len(keys):
            raise ValueError("duplicate exam sitting")
        return self


IssueCode = Literal[
    "H02", "H03", "H06", "H07", "H08", "H10", "H11", "H15", "H16", "H20",
    "UNKNOWN_REFERENCE", "INVALID_SITTING", "EXCLUDED_EXAM", "UNSCHEDULED_SITTING",
    "FIXED_DATE", "FIXED_SLOT", "FIXED_ROOM", "MANUAL_SLOT", "ROOM_COUNT",
    "ROOM_ADJACENCY", "EXAM_DATE", "DURATION", "SLOT_DURATION", "ALLOWED_ROOM",
    "CAPACITY", "UNAVAILABLE", "S05",
]


class ValidationIssue(WireModel):
    code: IssueCode
    reason: str
    severity: Literal["error", "warning", "information"] = "error"
    sitting_keys: list[str] = Field(default_factory=list)
    params: dict[str, str | int | bool | list[str]] = Field(default_factory=dict)


class ValidationResult(WireModel):
    valid: bool
    issues: list[ValidationIssue]
