"""Durable wire contract. Envelopes reject server-owned revision/status fields."""
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, JsonValue, model_validator

from app.scheduling.models import (
    Constraints, ExamEvent, Identifier, NonNegativeInt, PositiveInt,
    ProposalSnapshot, RegistrationSource, Room, Sitting, WireModel,
)


class Document(WireModel):
    # Preserve UI audit/annotation fields when round-tripping durable data.
    model_config = ConfigDict(alias_generator=WireModel.model_config['alias_generator'],
                              populate_by_name=True, extra="allow")
    __pydantic_extra__: dict[str, JsonValue] = Field(init=False)


class Request(WireModel):
    model_config = ConfigDict(alias_generator=WireModel.model_config['alias_generator'],
                              populate_by_name=True, extra="forbid")


class ReferenceExam(Document):
    code: str  # May be empty until a registration import supplies the exam number.
    title: str
    program: str
    spo: str
    semester: str
    requirement: str
    format: Literal["written", "digital", "other"]
    duration: NonNegativeInt
    examiner: str = ""
    estimate: NonNegativeInt | None = None


class Mapping(Document):
    code: Identifier
    shared_code: Identifier


class StoredRoom(Room, Document):
    pass


class ReferenceData(Document):
    exams: list[ReferenceExam] = Field(default_factory=list)
    rooms: list[StoredRoom] = Field(default_factory=list)
    mappings: list[Mapping] = Field(default_factory=list)
    history: list[dict[str, JsonValue]] = Field(default_factory=list)

    @model_validator(mode="after")
    def identities(self):
        if len({r.code for r in self.rooms}) != len(self.rooms):
            raise ValueError("duplicate room code")
        # Missing exam numbers are deliberately not deduplicated/matched by ''.
        keys = [(e.code, e.program, e.spo) for e in self.exams if e.code]
        if len(set(keys)) != len(keys):
            raise ValueError("duplicate exam code/programme/SPO")
        return self


class ReferenceDocument(Request):
    reference: ReferenceData
    imports: list[dict[str, JsonValue]] = Field(default_factory=list)


class ReferenceWrite(ReferenceDocument):
    expected_revision: NonNegativeInt


class CycleInputs(Document):
    constraints: Constraints
    registrations: dict[str, NonNegativeInt] | None = None
    registration_conflicts: list[tuple[str, str]] = Field(default_factory=list)
    registration_source: RegistrationSource | None = None

    @model_validator(mode="after")
    def no_server_fields(self):
        reserved = {"proposals", "id", "revision", "referenceRevision", "term", "year",
                    "currentProposalId", "archived", "nextProposalVersion"}
        if reserved & self.__pydantic_extra__.keys():
            raise ValueError("cycle metadata must not be stored in inputs")
        return self


class CycleCreate(Request):
    term: Literal["WS", "SS"]
    year: Annotated[int, Field(ge=2000, le=2200, strict=True)]
    inputs: CycleInputs


class CycleWrite(Request):
    expected_revision: NonNegativeInt
    inputs: CycleInputs


class RevisionRequest(Request):
    expected_revision: NonNegativeInt


class StoredEvent(ExamEvent, Document):
    pass


class StoredSnapshot(ProposalSnapshot):
    rooms: list[StoredRoom]
    events: list[StoredEvent]


class DraftContent(Request):
    events: list[StoredEvent]
    sittings: list[Sitting]

    @model_validator(mode="after")
    def unique(self):
        if len({e.code for e in self.events}) != len(self.events):
            raise ValueError("duplicate event code")
        keys = [(s.code, s.number) for s in self.sittings]
        if len(set(keys)) != len(keys):
            raise ValueError("duplicate sitting")
        return self


class DraftCreate(Request):
    expected_cycle_revision: NonNegativeInt
    expected_reference_revision: NonNegativeInt
    draft: DraftContent


class DraftWrite(DraftCreate):
    expected_edit_revision: NonNegativeInt


class ConfirmRequest(Request):
    expected_edit_revision: NonNegativeInt
    expected_cycle_revision: NonNegativeInt
    expected_reference_revision: NonNegativeInt
