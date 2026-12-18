import json
import os
import subprocess
import sys
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text


def test_fresh_process_reads_saved_data(clean_db, client, seeded):
    with clean_db.connect() as connection:
        schema = connection.scalar(text("SELECT current_schema()"))
    config = os.environ.copy()
    config["DURABILITY_TEST_URL"] = clean_db.url.render_as_string(hide_password=False)
    config["DURABILITY_TEST_SCHEMA"] = schema
    config["DURABILITY_TEST_PROPOSAL"] = seeded["id"]
    script = '''
import json, os
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.planning.service import PlanningService
engine = create_engine(os.environ['DURABILITY_TEST_URL'], connect_args={'options': '-csearch_path=' + os.environ['DURABILITY_TEST_SCHEMA']})
with Session(engine) as session:
    proposal = PlanningService(session, 'fresh-worker@example.org').get_proposal(os.environ['DURABILITY_TEST_PROPOSAL'])
    print(json.dumps(proposal['snapshot']))
engine.dispose()
'''
    result = subprocess.run([sys.executable, "-c", script], env=config, text=True, capture_output=True, check=True)
    assert json.loads(result.stdout) == seeded["snapshot"]


def test_new_migration_can_downgrade_and_upgrade_without_losing_old_tables(clean_db):
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    with clean_db.begin() as connection:
        config.attributes["connection"] = connection
        command.downgrade(config, "0002")
        tables = inspect(connection).get_table_names()
        assert "study_plans" in tables and "exam_prerequisites" in tables
        assert "planning_reference" not in tables
        command.upgrade(config, "head")
        assert connection.scalar(text("SELECT count(*) FROM planning_reference")) == 1
        assert connection.scalar(text("SELECT version_num FROM alembic_version")) == "0003"


def test_readiness_check_is_read_only(clean_db, monkeypatch, capsys):
    from app.planning import check_database
    monkeypatch.setattr(check_database, "database_engine", lambda: clean_db)
    assert check_database.main() == 0
    assert "Planning store ready" in capsys.readouterr().out
    with clean_db.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM planning_cycles")) == 0
        assert connection.scalar(text("SELECT revision FROM planning_reference WHERE id=1")) == 0
