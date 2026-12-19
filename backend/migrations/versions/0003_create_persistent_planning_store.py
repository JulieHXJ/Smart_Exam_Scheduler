"""Add durable planning aggregates, proposals and sittings; seed empty reference."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "planning_reference",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("document", JSONB(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by", sa.String(320)),
        sa.CheckConstraint("id = 1", name="ck_planning_reference_singleton"),
        sa.CheckConstraint("revision >= 0", name="ck_planning_reference_revision"),
    )
    op.create_table(
        "planning_cycles",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("term", sa.String(2), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("inputs", JSONB(), nullable=False),
        sa.Column("current_proposal_id", sa.String(36)),
        sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by", sa.String(320), nullable=False),
        sa.UniqueConstraint("term", "year", name="uq_planning_cycle_term_year"),
        sa.CheckConstraint("term IN ('WS', 'SS')", name="ck_planning_cycle_term"),
        sa.CheckConstraint("revision >= 0", name="ck_planning_cycle_revision"),
        sa.CheckConstraint("next_version > 0", name="ck_planning_cycle_next_version"),
    )
    op.create_table(
        "planning_proposals",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("cycle_id", sa.String(64), sa.ForeignKey("planning_cycles.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("edit_revision", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cycle_revision", sa.Integer(), nullable=False),
        sa.Column("reference_revision", sa.Integer(), nullable=False),
        sa.Column("baseline_id", sa.String(36), sa.ForeignKey("planning_proposals.id")),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("created_by", sa.String(320), nullable=False),
        sa.UniqueConstraint("cycle_id", "version", name="uq_planning_proposal_cycle_version"),
        sa.CheckConstraint("version > 0", name="ck_planning_proposal_version"),
        sa.CheckConstraint("edit_revision >= 0 AND cycle_revision >= 0 AND reference_revision >= 0", name="ck_planning_proposal_revisions"),
        sa.CheckConstraint("status IN ('draft', 'confirmed')", name="ck_planning_proposal_status"),
        sa.CheckConstraint("(status = 'confirmed') = (confirmed_at IS NOT NULL)", name="ck_planning_proposal_confirmation"),
    )
    op.create_index("ix_planning_proposals_cycle_id", "planning_proposals", ["cycle_id"])
    op.create_foreign_key("fk_planning_cycle_current_proposal", "planning_cycles", "planning_proposals", ["current_proposal_id"], ["id"])
    op.create_table(
        "planning_sittings",
        sa.Column("proposal_id", sa.String(36), sa.ForeignKey("planning_proposals.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("code", sa.Text(), primary_key=True),
        sa.Column("number", sa.Integer(), primary_key=True),
        sa.Column("placement", JSONB(), nullable=False),
        sa.CheckConstraint("number > 0", name="ck_planning_sitting_number"),
    )
    op.execute("""INSERT INTO planning_reference (id, document) VALUES
        (1, '{"reference": {"exams": [], "rooms": [], "mappings": [], "history": []}, "imports": []}'::jsonb)""")
    # SQLAlchemy/Alembic-created tables should not become a second public API.
    for table in ("planning_reference", "planning_cycles", "planning_proposals", "planning_sittings"):
        op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')
        op.execute(f'REVOKE ALL ON TABLE "{table}" FROM PUBLIC')
        for role in ("anon", "authenticated"):
            op.execute(sa.text(f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') "
                               f'THEN REVOKE ALL ON TABLE "{table}" FROM "{role}"; END IF; END $$;'))


def downgrade():
    op.drop_table("planning_sittings")
    op.drop_constraint("fk_planning_cycle_current_proposal", "planning_cycles", type_="foreignkey")
    op.drop_index("ix_planning_proposals_cycle_id", table_name="planning_proposals")
    op.drop_table("planning_proposals")
    op.drop_table("planning_cycles")
    op.drop_table("planning_reference")
