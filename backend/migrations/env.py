from alembic import context

from app.db.models import Base
from app.db.session import database_engine, database_url
from app.planning import models as planning_models  # register persistent tables


def run_migrations(connection):
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    context.configure(url=database_url(), target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    connection = context.config.attributes.get("connection")
    if connection is not None:
        run_migrations(connection)
    else:
        with database_engine().connect() as connection:
            run_migrations(connection)
