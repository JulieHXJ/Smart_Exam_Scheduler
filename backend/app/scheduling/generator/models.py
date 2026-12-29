from dataclasses import dataclass
from typing import Literal
from pydantic import Field

from ..models import WireModel


class GenerationNotice(WireModel):
    code: Literal["MISSING_EXAM_NUMBER", "UNMATCHED_REGISTRATION", "ORPHANED_PREVIOUS_EVENT"]
    severity: Literal["error", "warning"]
    params: dict[str, str | int] = Field(default_factory=dict)


class GenerationInfo(WireModel):
    engine: Literal["greedy-v1"] = "greedy-v1"
    origin: Literal["generator", "browser-import"] = "generator"
    source_proposal_id: str | None = None
    notices: list[GenerationNotice] = Field(default_factory=list)


class PendingExam(WireModel):
    code: str
    missing_sittings: list[int]
    reason: Literal["DURATION_MISSING", "NO_ELIGIBLE_LABS", "NO_ELIGIBLE_ROOMS", "NO_FITTING_SLOT",
                    "INSUFFICIENT_SEATS", "MANUAL_PLACEMENT_REQUIRED", "CONSTRAINT_CONFLICT"]


class GenerationInputError(Exception):
    def __init__(self, notices):
        self.notices = notices
        super().__init__("locked source events require reference data")


class GenerationLimit(Exception):
    pass


@dataclass
class Budget:
    limit: int = 250_000
    evaluations: int = 0

    def tick(self):
        self.evaluations += 1
        if self.evaluations > self.limit:
            raise GenerationLimit("candidate evaluation limit exceeded")
