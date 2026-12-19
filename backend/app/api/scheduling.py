from fastapi import APIRouter

from app.scheduling.models import ProposalSnapshot, ValidationResult
from app.scheduling.validator import validate_snapshot
from app.scheduling.rules.shared_exams import ResolutionRequest, resolve

router = APIRouter(prefix="/scheduling", tags=["scheduling"])


@router.post("/validate", response_model=ValidationResult)
def validate_proposal(snapshot: ProposalSnapshot) -> ValidationResult:
    """Validate the supplied snapshot without loading or changing a proposal."""
    return validate_snapshot(snapshot)


# Stateless canonicalization; no proposal generation and no database writes.
@router.post("/resolve-shared-exams")
def resolve_shared_exams(request: ResolutionRequest):
    return resolve(request)
