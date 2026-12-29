"""Durable wire contract. Envelopes reject server-owned revision/status fields."""
from datetime import date
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, JsonValue, model_validator

from app.scheduling.generator.models import GenerationInfo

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
    second_examiner: str | None = None
    tags: list[str] | None = None


class Mapping(Document):
    code: Identifier
    shared_code: Identifier
    source_program: str | None = None
    source_spo: str | None = None
    target_program: str | None = None
    target_spo: str | None = None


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


class RegistrationDecision(Document):
    included: bool


class CycleInputs(Document):
    constraints: Constraints
    registrations: dict[str, NonNegativeInt] | None = None
    registration_conflicts: list[tuple[str, str]] = Field(default_factory=list)
    registration_source: RegistrationSource | None = None
    registration_decisions: dict[str, RegistrationDecision] = Field(default_factory=dict)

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
    examiner_edited: bool | None = None
    duration_edited: bool | None = None
    second_examiner_edited: bool | None = None
    scope_edited: bool | None = None
    tags: list[str] | None = None


class StoredSnapshot(ProposalSnapshot):
    generation: GenerationInfo | None = None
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


class GenerateRequest(Request):
    expected_cycle_revision: NonNegativeInt
    expected_reference_revision: NonNegativeInt
    previous_proposal_id: str | None = None
    expected_previous_edit_revision: NonNegativeInt | None = None

    @model_validator(mode="after")
    def previous_guard(self):
        if (self.previous_proposal_id is None) != (self.expected_previous_edit_revision is None):
            raise ValueError("previous proposal ID and expected edit revision must be supplied together")
        return self


class SuggestRequest(ConfirmRequest):
    code: str = Field(min_length=1)
    number: int = Field(gt=0, strict=True)
    preferred_date: date | None = None
    preferred_slot: str | None = None
    preferred_room: str | None = None
    rebalance: bool = False
    draft: DraftContent | None = None


class PreviewRequest(ConfirmRequest):
    draft: DraftContent


class BatchSuggestRequest(PreviewRequest):
    code: Identifier
    preferred_date: date | None = None
    release_manual: bool = False


class BrowserCycle(CycleCreate):
    drafts: list[DraftContent] = Field(default_factory=list, max_length=100)


class BrowserImport(ReferenceDocument):
    expected_reference_revision: NonNegativeInt
    cycles: list[BrowserCycle] = Field(default_factory=list, max_length=50)
