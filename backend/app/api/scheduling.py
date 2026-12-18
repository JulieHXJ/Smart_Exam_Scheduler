from fastapi import APIRouter

from app.scheduling.models import ProposalSnapshot, ValidationResult
from app.scheduling.validator import validate_snapshot

router = APIRouter(prefix="/scheduling", tags=["scheduling"])


@router.post("/validate", response_model=ValidationResult)
def validate_proposal(snapshot: ProposalSnapshot) -> ValidationResult:
    """Validate the supplied snapshot without loading or changing a proposal."""
    return validate_snapshot(snapshot)
