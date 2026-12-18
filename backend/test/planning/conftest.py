"""PostgreSQL integration tests use a private random schema in a TEST database."""
import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.api import planning_store
from app.auth.core import get_current_user
from app.main import app


@pytest.fixture(scope="session")
def pg_engine():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("set TEST_DATABASE_URL to a disposable PostgreSQL test database")
    parsed = make_url(url)
    if parsed.get_backend_name() != "postgresql" or not (parsed.database or "").endswith("_test"):
        pytest.fail("TEST_DATABASE_URL must be PostgreSQL and its database name must end in _test")
    schema = "planning_test_" + uuid4().hex
    admin = create_engine(url)
    with admin.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"}, pool_size=5)
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    try:
        with engine.begin() as connection:
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
        yield engine
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


@pytest.fixture
def clean_db(pg_engine):
    from app.planning.models import PlanningReference
    with pg_engine.begin() as connection:
        connection.execute(text("TRUNCATE planning_sittings, planning_cycles, planning_proposals, planning_reference CASCADE"))
        connection.execute(PlanningReference.__table__.insert().values(id=1, revision=0, document={
            "reference": {"rooms": [], "exams": [], "mappings": [], "history": []}, "imports": []}))
    return pg_engine


@pytest.fixture
def identity():
    return {"email": "staff@example.org", "role": "admin"}


@pytest.fixture
def client(clean_db, identity, monkeypatch):
    old = app.dependency_overrides.copy()
    app.dependency_overrides[get_current_user] = lambda: identity
    monkeypatch.setattr(planning_store, "database_engine", lambda: clean_db)
    with TestClient(app) as session:
        yield session
    app.dependency_overrides.clear()
    app.dependency_overrides.update(old)


@pytest.fixture
def data():
    return {
        "reference": {"expectedRevision": 0, "reference": {
            "exams": [{"code": "A", "title": "Database", "program": "IIS", "spo": "2024", "semester": "3",
                       "requirement": "Mandatory", "format": "written", "duration": 60, "tags": ["test"]}],
            "rooms": [{"code": "M1.01", "name": "M1.01", "capacity": 30, "digital": False}],
            "mappings": [], "history": [],
        }, "imports": [{"id": "import-1", "file": "study.pdf", "audit": {"excluded": ["oral"]}}]},
        "cycle": {"term": "WS", "year": 2026, "inputs": {
            "constraints": {"periods": [{"start": "2027-01-21", "end": "2027-01-22"}], "weekdays": [4, 5],
                            "slots": [{"id": "first", "start": "09:00", "end": "10:00"}], "blocks": []},
            "registrations": {"A": 25},
            "registrationDetails": {"A": {"titles": ["Database"], "programmes": ["IIS"]}},
            "registrationImport": {"file": "registrations.xlsx", "previous": None},
        }},
        "proposal": {"expectedCycleRevision": 0, "expectedReferenceRevision": 1, "draft": {
            "events": [{"code": "A", "duration": 60, "students": 1, "digital": False, "sittings": 1,
                        "excluded": False, "countSource": "Registered", "manual": True, "tags": ["persist me"]}],
            "sittings": [{"code": "A", "number": 1, "date": "2027-01-21", "slotId": "first", "room": "M1.01"}],
        }},
    }


@pytest.fixture
def seeded(client, data):
    assert client.put("/api/planning/reference", json=data["reference"]).status_code == 200
    assert client.post("/api/planning/cycles", json=data["cycle"]).status_code == 201
    response = client.post("/api/planning/cycles/ws-2026/proposals", json=data["proposal"])
    assert response.status_code == 201, response.text
    return response.json()
