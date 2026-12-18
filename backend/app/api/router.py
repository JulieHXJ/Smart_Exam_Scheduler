
from fastapi import APIRouter, Depends

from app.data.mock_data import exams, registrations, rooms, students

from app.api.planning_cycle import router as planning_cycles_router
from app.api.rooms import router as rooms_router
from app.api.proposals import router as proposals_router
from app.api.auth import router as auth_router
from app.api.planning_store import router as planning_store_router
from app.api.demo_mode import require_demo_api
from app.api.scheduling import router as scheduling_router
from app.api.spreadsheet_imports import router as spreadsheet_imports_router

from app.auth.core import get_current_user, require_admin


router = APIRouter()

# Public authentication endpoints
router.include_router(auth_router)
router.include_router(spreadsheet_imports_router)

# Protected planning endpoints
router.include_router(scheduling_router, dependencies=[Depends(get_current_user)])
router.include_router(planning_store_router)

router.include_router(
    planning_cycles_router,
    dependencies=[Depends(get_current_user), Depends(require_demo_api)],
)

router.include_router(
    rooms_router,
    dependencies=[Depends(require_admin), Depends(require_demo_api)],
)

router.include_router(
    proposals_router,
    dependencies=[Depends(get_current_user), Depends(require_demo_api)],
)


@router.get("/exams", dependencies=[Depends(get_current_user), Depends(require_demo_api)])
def get_exams():
    return exams


@router.get("/rooms", dependencies=[Depends(get_current_user), Depends(require_demo_api)])
def get_rooms():
    return rooms


@router.get("/students", dependencies=[Depends(get_current_user), Depends(require_demo_api)])
def get_students():
    return students


@router.get("/registrations", dependencies=[Depends(get_current_user), Depends(require_demo_api)])
def get_registrations():
    return registrations
