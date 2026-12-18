"""SQL access only. Transaction policy and rule evaluation live in service.py."""
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .models import PlanningCycle, PlanningProposal, PlanningReference, PlanningSitting


class Repository:
    def __init__(self, session: Session):
        self.session = session

    def reference(self, lock=False):
        query = select(PlanningReference).where(PlanningReference.id == 1)
        return self.session.scalar(query.with_for_update() if lock else query)

    def cycle(self, cycle_id, lock=False):
        query = select(PlanningCycle).where(PlanningCycle.id == cycle_id)
        return self.session.scalar(query.with_for_update() if lock else query)

    def proposal(self, proposal_id, lock=False):
        query = select(PlanningProposal).where(PlanningProposal.id == proposal_id)
        return self.session.scalar(query.with_for_update() if lock else query)

    def cycles(self):
        return self.session.scalars(select(PlanningCycle).order_by(PlanningCycle.year.desc(), PlanningCycle.term)).all()

    def proposals(self, cycle_id):
        return self.session.scalars(select(PlanningProposal).where(
            PlanningProposal.cycle_id == cycle_id).order_by(PlanningProposal.version)).all()

    def sittings(self, proposal_id):
        return self.session.scalars(select(PlanningSitting).where(PlanningSitting.proposal_id == proposal_id)
                                    .order_by(PlanningSitting.code, PlanningSitting.number)).all()

    def replace_sittings(self, proposal_id, sittings):
        self.session.execute(delete(PlanningSitting).where(PlanningSitting.proposal_id == proposal_id))
        self.session.add_all([PlanningSitting(proposal_id=proposal_id, code=s.code, number=s.number,
                                             placement=s.model_dump(mode="json", by_alias=True, exclude_none=True))
                              for s in sittings])
