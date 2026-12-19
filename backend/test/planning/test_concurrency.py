from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from sqlalchemy.orm import Session

from app.planning.schemas import ConfirmRequest, CycleWrite, DraftCreate, ReferenceWrite
from app.planning.service import PlanningService, StoreError


def race(engine, operation):
    start = Barrier(2)

    def run():
        with Session(engine) as session:
            start.wait(timeout=10)
            try:
                operation(PlanningService(session, "concurrent@example.org"))
                return "ok"
            except StoreError as error:
                return error.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run) for _ in range(2)]
        return sorted(f.result(timeout=20) for f in futures)


def test_concurrent_cycle_edits_one_wins(clean_db, client, data, seeded):
    body = CycleWrite(expected_revision=0, inputs=data["cycle"]["inputs"])
    assert race(clean_db, lambda service: service.put_cycle("ws-2026", body)) == ["STALE_CYCLE", "ok"]
    assert client.get("/api/planning/cycles/ws-2026").json()["revision"] == 1


def test_concurrent_reference_edits_one_wins(clean_db, client, data, seeded):
    body = ReferenceWrite.model_validate({**data["reference"], "expectedRevision": 1})
    assert race(clean_db, lambda service: service.put_reference(body)) == ["STALE_REFERENCE", "ok"]


def test_concurrent_double_confirmation_one_wins(clean_db, client, seeded):
    body = ConfirmRequest(expected_edit_revision=0, expected_cycle_revision=0, expected_reference_revision=1)
    assert race(clean_db, lambda service: service.confirm_proposal(seeded["id"], body)) == ["PROPOSAL_ALREADY_CONFIRMED", "ok"]


def test_concurrent_version_allocation_is_unique(clean_db, client, data, seeded):
    body = DraftCreate.model_validate(data["proposal"])
    assert race(clean_db, lambda service: service.create_proposal("ws-2026", body)) == ["ok", "ok"]
    cycle = client.get("/api/planning/cycles/ws-2026").json()
    assert [p["version"] for p in cycle["proposals"]] == [1, 2, 3]
    assert cycle["nextProposalVersion"] == 4
