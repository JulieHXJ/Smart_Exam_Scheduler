"""Durable workspace aggregates and relational proposal/sitting identities."""
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.models import Base


class PlanningReference(Base):
    __tablename__ = "planning_reference"
    __table_args__ = (sa.CheckConstraint("id = 1", name="ck_planning_reference_singleton"),
                      sa.CheckConstraint("revision >= 0", name="ck_planning_reference_revision"))
    id: Mapped[int] = mapped_column(primary_key=True)
    revision: Mapped[int] = mapped_column(default=0, server_default="0")
    document: Mapped[dict] = mapped_column(sa.JSON().with_variant(JSONB(), "postgresql"))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.func.now())
    updated_by: Mapped[str | None] = mapped_column(sa.String(320))


class PlanningCycle(Base):
    __tablename__ = "planning_cycles"
    __table_args__ = (
        sa.UniqueConstraint("term", "year", name="uq_planning_cycle_term_year"),
        sa.CheckConstraint("term IN ('WS', 'SS')", name="ck_planning_cycle_term"),
        sa.CheckConstraint("revision >= 0", name="ck_planning_cycle_revision"),
        sa.CheckConstraint("next_version > 0", name="ck_planning_cycle_next_version"),
    )
    id: Mapped[str] = mapped_column(sa.String(64), primary_key=True)
    term: Mapped[str] = mapped_column(sa.String(2))
    year: Mapped[int]
    revision: Mapped[int] = mapped_column(default=0, server_default="0")
    next_version: Mapped[int] = mapped_column(default=1, server_default="1")
    inputs: Mapped[dict] = mapped_column(sa.JSON().with_variant(JSONB(), "postgresql"))
    current_proposal_id: Mapped[str | None] = mapped_column(
        sa.ForeignKey("planning_proposals.id", use_alter=True, name="fk_planning_cycle_current_proposal"))
    archived: Mapped[bool] = mapped_column(default=False, server_default=sa.false())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.func.now())
    updated_by: Mapped[str] = mapped_column(sa.String(320))


class PlanningProposal(Base):
    __tablename__ = "planning_proposals"
    __table_args__ = (
        sa.UniqueConstraint("cycle_id", "version", name="uq_planning_proposal_cycle_version"),
        sa.CheckConstraint("version > 0", name="ck_planning_proposal_version"),
        sa.CheckConstraint("edit_revision >= 0 AND cycle_revision >= 0 AND reference_revision >= 0", name="ck_planning_proposal_revisions"),
        sa.CheckConstraint("status IN ('draft', 'confirmed')", name="ck_planning_proposal_status"),
        sa.CheckConstraint("(status = 'confirmed') = (confirmed_at IS NOT NULL)", name="ck_planning_proposal_confirmation"),
    )
    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True)
    cycle_id: Mapped[str] = mapped_column(sa.ForeignKey("planning_cycles.id"), index=True)
    version: Mapped[int]
    edit_revision: Mapped[int] = mapped_column(default=0, server_default="0")
    cycle_revision: Mapped[int]
    reference_revision: Mapped[int]
    baseline_id: Mapped[str | None] = mapped_column(sa.ForeignKey("planning_proposals.id"))
    status: Mapped[str] = mapped_column(sa.String(16), default="draft", server_default="draft")
    snapshot: Mapped[dict] = mapped_column(sa.JSON().with_variant(JSONB(), "postgresql"))  # Sittings live in planning_sittings.
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.func.now())
    confirmed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_by: Mapped[str] = mapped_column(sa.String(320))


class PlanningSitting(Base):
    __tablename__ = "planning_sittings"
    __table_args__ = (sa.CheckConstraint("number > 0", name="ck_planning_sitting_number"),)
    proposal_id: Mapped[str] = mapped_column(sa.ForeignKey("planning_proposals.id", ondelete="CASCADE"), primary_key=True)
    code: Mapped[str] = mapped_column(sa.Text, primary_key=True)
    number: Mapped[int] = mapped_column(primary_key=True)
    placement: Mapped[dict] = mapped_column(sa.JSON().with_variant(JSONB(), "postgresql"))
