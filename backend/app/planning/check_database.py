"""Read-only deployment check: python -m app.planning.check_database."""
from sqlalchemy import inspect, select, text
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import database_engine
from .models import PlanningReference


def main():
    required = {"planning_reference", "planning_cycles", "planning_proposals", "planning_sittings"}
    try:
        with database_engine().connect() as connection:
            missing = required - set(inspect(connection).get_table_names())
            if missing:
                print("Missing planning tables:", ", ".join(sorted(missing)))
                print("Run: python -m alembic upgrade head")
                return 1
            revision = connection.scalar(select(PlanningReference.revision).where(PlanningReference.id == 1))
            if revision is None:
                print("Missing reference singleton; check the migration history.")
                return 1
            print("Planning store ready. Alembic revision:", connection.scalar(text("SELECT version_num FROM alembic_version")))
            print("Reference revision:", revision)
            return 0
    except (RuntimeError, SQLAlchemyError) as error:
        print("Database check failed:", type(error).__name__)
        print("Check DATABASE_URL, SSL settings and migrations. No credentials were printed.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
