"""HTTP adapter for PostgreSQL planning state; no generation algorithm here."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from app.auth.core import get_current_user, require_admin
from app.db.session import database_engine
from app.planning.schemas import (
    ConfirmRequest, CycleCreate, CycleWrite, DraftCreate, DraftWrite, ReferenceWrite, RevisionRequest, GenerateRequest, SuggestRequest, PreviewRequest, BatchSuggestRequest, BrowserImport,
)
from app.planning.service import PlanningService, StoreError

router = APIRouter(prefix="/planning", tags=["Persistent planning"], dependencies=[Depends(get_current_user)])


def get_store(user=Depends(get_current_user)):
    try:
        engine = database_engine()
    except RuntimeError:
        raise HTTPException(503, detail={"code": "DATABASE_NOT_CONFIGURED"}) from None
    try:
        with Session(engine) as session:
            yield PlanningService(session, user["email"])
    except StoreError as error:
        raise HTTPException(error.status, detail={"code": error.code, **error.params}) from None
    except (OperationalError, ProgrammingError):
        raise HTTPException(503, detail={"code": "DATABASE_UNAVAILABLE", "hint": "Check database connection and Alembic migrations."}) from None


@router.get("/reference")
def get_reference(store=Depends(get_store)):
    return store.get_reference()


@router.put("/reference", dependencies=[Depends(require_admin)])
def put_reference(body: ReferenceWrite, store=Depends(get_store)):
    return store.put_reference(body)


@router.get("/cycles")
def list_cycles(store=Depends(get_store)):
    return store.list_cycles()


@router.post("/cycles", status_code=201, dependencies=[Depends(require_admin)])
def create_cycle(body: CycleCreate, store=Depends(get_store)):
    return store.create_cycle(body)


@router.get("/cycles/{cycle_id}")
def get_cycle(cycle_id: str, store=Depends(get_store)):
    return store.get_cycle(cycle_id)


@router.put("/cycles/{cycle_id}", dependencies=[Depends(require_admin)])
def put_cycle(cycle_id: str, body: CycleWrite, store=Depends(get_store)):
    return store.put_cycle(cycle_id, body)


@router.post("/cycles/{cycle_id}/archive", dependencies=[Depends(require_admin)])
def archive_cycle(cycle_id: str, body: RevisionRequest, store=Depends(get_store)):
    return store.archive_cycle(cycle_id, body)


@router.post("/cycles/{cycle_id}/proposals", status_code=201, dependencies=[Depends(require_admin)])
def create_proposal(cycle_id: str, body: DraftCreate, store=Depends(get_store)):
    return store.create_proposal(cycle_id, body)


@router.get("/proposals/{proposal_id}")
def get_proposal(proposal_id: str, store=Depends(get_store)):
    return store.get_proposal(proposal_id)


@router.put("/proposals/{proposal_id}", dependencies=[Depends(require_admin)])
def put_proposal(proposal_id: str, body: DraftWrite, store=Depends(get_store)):
    return store.put_proposal(proposal_id, body)


@router.post("/proposals/{proposal_id}/validate")
def validate_proposal(proposal_id: str, store=Depends(get_store)):
    return store.validate_proposal(proposal_id)


@router.post("/proposals/{proposal_id}/confirm", dependencies=[Depends(require_admin)])
def confirm_proposal(proposal_id: str, body: ConfirmRequest, store=Depends(get_store)):
    return store.confirm_proposal(proposal_id, body)


@router.post("/cycles/{cycle_id}/proposals/generate", status_code=201, dependencies=[Depends(require_admin)])
def generate_proposal(cycle_id: str, body: GenerateRequest, store=Depends(get_store)):
    return store.generate_proposal(cycle_id, body)


@router.post("/proposals/{proposal_id}/suggestions")
def suggest_placements(proposal_id: str, body: SuggestRequest, store=Depends(get_store)):
    return store.suggest_placements(proposal_id, body)


@router.post("/proposals/{proposal_id}/preview")
def preview_proposal(proposal_id: str, body: PreviewRequest, store=Depends(get_store)):
    return store.preview_proposal(proposal_id, body)


@router.post("/proposals/{proposal_id}/batch-suggestions")
def suggest_batches(proposal_id: str, body: BatchSuggestRequest, store=Depends(get_store)):
    return store.preview_proposal(proposal_id, body, batch=True)


@router.post("/import-browser-workspace", status_code=201, dependencies=[Depends(require_admin)])
def import_browser_workspace(body: BrowserImport, store=Depends(get_store)):
    return store.import_browser_workspace(body)
