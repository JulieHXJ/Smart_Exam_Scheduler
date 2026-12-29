"""Transactional planning operations. Lock order: reference → cycle → proposal."""
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy.exc import IntegrityError

from app.scheduling.generator.models import Budget, GenerationInfo, GenerationInputError, GenerationLimit
from app.scheduling.generator.events import input_notices
from app.scheduling.generator.proposal import generate_proposal, pending_exams, suggest_placements
from app.scheduling.generator.batching import plan_exam_sittings
from app.scheduling.rules.shared_exams import SharedReference, registration_count, registration_conflicts, shared_code
from app.scheduling.validator import validate_snapshot
from .models import PlanningCycle, PlanningProposal
from .repository import Repository
from .schemas import CycleInputs, DraftContent, ReferenceData, StoredSnapshot


def now():
    return datetime.now(timezone.utc)


class StoreError(Exception):
    def __init__(self, code, status=409, **params):
        self.code, self.status, self.params = code, status, params
        super().__init__(code)


class PlanningService:
    def __init__(self, session, actor):
        self.session = session
        self.repo = Repository(session)
        self.actor = actor

    def _reference(self, lock=False):
        reference = self.repo.reference(lock)
        if reference is None:
            raise StoreError("MIGRATIONS_REQUIRED", 503)
        return reference

    def _cycle(self, cycle_id, lock=False, writable=False):
        cycle = self.repo.cycle(cycle_id, lock)
        if cycle is None:
            raise StoreError("CYCLE_NOT_FOUND", 404)
        if writable and cycle.archived:
            raise StoreError("CYCLE_ARCHIVED")
        return cycle

    @staticmethod
    def _revision(actual, expected, code):
        if actual != expected:
            raise StoreError(code, expected=expected, actual=actual)

    def _locked_proposal(self, proposal_id, writable=True):
        reference = self._reference(lock=True)
        # Reference lock serializes all writers, including create/confirm/archive.
        found = self.repo.proposal(proposal_id)
        if found is None:
            raise StoreError("PROPOSAL_NOT_FOUND", 404)
        cycle = self._cycle(found.cycle_id, lock=True, writable=writable)
        proposal = self.repo.proposal(proposal_id, lock=True)
        return reference, cycle, proposal

    def _fresh(self, reference, cycle, proposal):
        self._revision(cycle.revision, proposal.cycle_revision, "STALE_CYCLE")
        self._revision(reference.revision, proposal.reference_revision, "STALE_REFERENCE")
        if cycle.current_proposal_id != proposal.baseline_id:
            raise StoreError("BASELINE_CHANGED")

    def _expected(self, reference, cycle, request):
        self._revision(cycle.revision, request.expected_cycle_revision, "STALE_CYCLE")
        self._revision(reference.revision, request.expected_reference_revision, "STALE_REFERENCE")

    def _stored_snapshot(self, proposal):
        return StoredSnapshot.model_validate({**proposal.snapshot,
                    "sittings": [row.placement for row in self.repo.sittings(proposal.id)]})

    def _snapshot(self, reference, cycle, draft, generation=None):
        # The client edits events/placements, not the database-owned room,
        # constraint or registration conflict snapshots used for confirmation.
        events = [event.model_copy(deep=True) for event in draft.events]
        registered = cycle.inputs.get("registrations")
        source = cycle.inputs.get("registrationSource")
        shared = SharedReference.model_validate(reference.document["reference"])
        for event in events:
            canonical = shared_code(event.code, shared)
            if canonical != event.code:
                raise StoreError("NON_CANONICAL_EVENT", eventCode=event.code, canonicalCode=canonical)
            count = registration_count(event.code, registered, shared)
            if count is not None and event.count_source != "Manual":
                event.students = count
                event.count_source = "Historical" if source and source.get("historical") else "Registered"
        graph = registration_conflicts(cycle.inputs.get("registrationConflicts", []), shared)
        return StoredSnapshot.model_validate({
            "constraints": cycle.inputs["constraints"],
            "rooms": reference.document["reference"]["rooms"],
            "events": [event.model_dump(mode="json", by_alias=True) for event in events],
            "sittings": [s.model_dump(mode="json", by_alias=True) for s in draft.sittings],
            "registrationConflicts": graph,
            "registrationSource": source,
            "generation": generation,
        })

    def _proposal_response(self, row):
        return dict(id=row.id, cycleId=row.cycle_id, version=row.version, editRevision=row.edit_revision,
                    revision=row.cycle_revision, referenceRevision=row.reference_revision,
                    baselineId=row.baseline_id, status=row.status, createdAt=row.created_at.astimezone(timezone.utc),
                    confirmedAt=row.confirmed_at.astimezone(timezone.utc) if row.confirmed_at else None,
                    snapshot=self._stored_snapshot(row).model_dump(mode="json", by_alias=True))

    def _cycle_response(self, row, with_proposals=True):
        result = dict(id=row.id, term=row.term, year=row.year, revision=row.revision,
                      nextProposalVersion=row.next_version, currentProposalId=row.current_proposal_id,
                      archived=row.archived, inputs=row.inputs)
        if with_proposals:
            result["proposals"] = [self._proposal_response(p) for p in self.repo.proposals(row.id)]
        return result

    def get_reference(self):
        with self.session.begin():
            row = self._reference()
            return dict(revision=row.revision, **row.document)

    def put_reference(self, request):
        with self.session.begin():
            row = self._reference(lock=True)
            self._revision(row.revision, request.expected_revision, "STALE_REFERENCE")
            row.document = request.model_dump(mode="json", by_alias=True, exclude={"expected_revision"})
            row.revision += 1
            row.updated_at, row.updated_by = now(), self.actor
            return dict(revision=row.revision, **row.document)

    def list_cycles(self):
        with self.session.begin():
            return [self._cycle_response(c, with_proposals=False) for c in self.repo.cycles()]

    def get_cycle(self, cycle_id):
        with self.session.begin():
            return self._cycle_response(self._cycle(cycle_id))

    def create_cycle(self, request):
        try:
            with self.session.begin():
                self._reference(lock=True)
                cycle_id = f"{request.term.lower()}-{request.year}"
                if self.repo.cycle(cycle_id):
                    raise StoreError("CYCLE_ALREADY_EXISTS")
                row = PlanningCycle(id=cycle_id, term=request.term, year=request.year,
                                    inputs=request.inputs.model_dump(mode="json", by_alias=True),
                                    updated_by=self.actor)
                self.session.add(row)
                self.session.flush()
                return self._cycle_response(row)
        except IntegrityError:
            raise StoreError("CYCLE_ALREADY_EXISTS") from None

    def put_cycle(self, cycle_id, request):
        with self.session.begin():
            self._reference(lock=True)
            row = self._cycle(cycle_id, lock=True, writable=True)
            self._revision(row.revision, request.expected_revision, "STALE_CYCLE")
            row.inputs = request.inputs.model_dump(mode="json", by_alias=True)
            row.revision += 1
            row.updated_at, row.updated_by = now(), self.actor
            return self._cycle_response(row)

    def archive_cycle(self, cycle_id, request):
        with self.session.begin():
            self._reference(lock=True)
            row = self._cycle(cycle_id, lock=True, writable=True)
            self._revision(row.revision, request.expected_revision, "STALE_CYCLE")
            row.archived = True
            row.revision += 1
            row.updated_at, row.updated_by = now(), self.actor
            return self._cycle_response(row)

    def create_proposal(self, cycle_id, request):
        with self.session.begin():
            reference = self._reference(lock=True)
            cycle = self._cycle(cycle_id, lock=True, writable=True)
            self._expected(reference, cycle, request)
            snapshot = self._snapshot(reference, cycle, request.draft)
            return self._proposal_response(self._save_proposal(reference, cycle, snapshot))

    def _save_proposal(self, reference, cycle, snapshot):
        proposal = PlanningProposal(
            id=str(uuid4()), cycle_id=cycle.id, version=cycle.next_version,
            cycle_revision=cycle.revision, reference_revision=reference.revision,
            baseline_id=cycle.current_proposal_id,
            snapshot=snapshot.model_dump(mode="json", by_alias=True, exclude={"sittings"}),
            created_by=self.actor)
        cycle.next_version += 1
        self.session.add(proposal)
        self.session.flush()
        self.repo.replace_sittings(proposal.id, snapshot.sittings)
        self.session.flush()
        return proposal

    @staticmethod
    def _diagnostics(snapshot):
        validation = validate_snapshot(snapshot)
        pending = pending_exams(snapshot)
        notices = snapshot.generation.notices if snapshot.generation else []
        return dict(validation=validation.model_dump(mode="json", by_alias=True),
                    pending=[p.model_dump(mode="json", by_alias=True) for p in pending],
                    notices=[n.model_dump(mode="json", by_alias=True) for n in notices],
                    readyForConfirmation=bool(snapshot.sittings) and validation.valid and not pending
                    and not any(n.severity == "error" for n in notices))

    def generate_proposal(self, cycle_id, request):
        with self.session.begin():
            reference = self._reference(lock=True)
            cycle = self._cycle(cycle_id, lock=True, writable=True)
            self._expected(reference, cycle, request)
            previous = None
            previous_row = None
            if request.previous_proposal_id is not None:
                previous_row = self.repo.proposal(request.previous_proposal_id, lock=True)
                if previous_row is None:
                    raise StoreError("PROPOSAL_NOT_FOUND", 404)
                if previous_row.cycle_id != cycle.id:
                    raise StoreError("SOURCE_CYCLE_MISMATCH")
                self._revision(previous_row.edit_revision, request.expected_previous_edit_revision, "STALE_PROPOSAL")
                previous = self._stored_snapshot(previous_row)
            try:
                generated = generate_proposal(
                    CycleInputs.model_validate(cycle.inputs),
                    ReferenceData.model_validate(reference.document["reference"]), reference.revision,
                    previous, previous_row.reference_revision if previous_row else None)
            except GenerationInputError as error:
                raise StoreError("SOURCE_LOCKED_EVENT_MISSING_REFERENCE",
                                 notices=[n.model_dump(mode="json", by_alias=True) for n in error.notices]) from None
            except GenerationLimit:
                raise StoreError("GENERATION_LIMIT_EXCEEDED", limit=Budget().limit) from None
            snapshot = generated.snapshot
            snapshot.generation.source_proposal_id = request.previous_proposal_id
            row = self._save_proposal(reference, cycle, snapshot)
            before = {(s.code, s.number): s for s in previous.sittings} if previous else {}
            after = {(s.code, s.number): s for s in snapshot.sittings}
            changes = []
            for key in sorted(before.keys() | after.keys()):
                old, new = before.get(key), after.get(key)
                if old != new:
                    changes.append(dict(code=key[0], number=key[1],
                                        before=old.model_dump(mode="json", by_alias=True) if old else None,
                                        after=new.model_dump(mode="json", by_alias=True) if new else None))
            return dict(**self._proposal_response(row), **self._diagnostics(snapshot),
                        evaluations=generated.evaluations, changes=changes)

    def suggest_placements(self, proposal_id, request):
        with self.session.begin():
            reference, cycle, row = self._locked_proposal(proposal_id, writable=False)
            if row.status != "draft":
                raise StoreError("PROPOSAL_IMMUTABLE")
            self._expected(reference, cycle, request)
            self._fresh(reference, cycle, row)
            self._revision(row.edit_revision, request.expected_edit_revision, "STALE_PROPOSAL")
            snapshot = self._stored_snapshot(row)
            if request.draft is not None:
                snapshot = self._snapshot(reference, cycle, request.draft, snapshot.generation)
            event = next((e for e in snapshot.events if e.code == request.code and not e.excluded), None)
            if event is None or request.number > event.sittings:
                raise StoreError("SITTING_NOT_FOUND", 404)
            try:
                placements = suggest_placements(snapshot, event, request.number, request.preferred_date,
                                                request.preferred_slot, request.preferred_room, request.rebalance)
            except GenerationLimit:
                raise StoreError("GENERATION_LIMIT_EXCEEDED", limit=Budget().limit) from None
            return dict(proposalId=row.id, editRevision=row.edit_revision,
                        suggestions=[s.model_dump(mode="json", by_alias=True) for s in placements])

    def get_proposal(self, proposal_id):
        with self.session.begin():
            row = self.repo.proposal(proposal_id)
            if row is None:
                raise StoreError("PROPOSAL_NOT_FOUND", 404)
            return self._proposal_response(row)

    def put_proposal(self, proposal_id, request):
        with self.session.begin():
            reference, cycle, row = self._locked_proposal(proposal_id)
            if row.status != "draft":
                raise StoreError("PROPOSAL_IMMUTABLE")
            self._expected(reference, cycle, request)
            self._fresh(reference, cycle, row)
            self._revision(row.edit_revision, request.expected_edit_revision, "STALE_PROPOSAL")
            snapshot = self._snapshot(reference, cycle, request.draft, self._stored_snapshot(row).generation)
            row.snapshot = snapshot.model_dump(mode="json", by_alias=True, exclude={"sittings"})
            row.edit_revision += 1
            self.repo.replace_sittings(row.id, snapshot.sittings)
            self.session.flush()
            return self._proposal_response(row)

    def validate_proposal(self, proposal_id):
        with self.session.begin():
            reference, cycle, row = self._locked_proposal(proposal_id, writable=False)
            snapshot = self._stored_snapshot(row)
            if row.status == "draft":
                self._fresh(reference, cycle, row)
                snapshot = self._snapshot(reference, cycle, DraftContent(events=snapshot.events, sittings=snapshot.sittings), snapshot.generation)
            diagnostics = self._diagnostics(snapshot)
            validation = diagnostics.pop("validation")
            diagnostics["readyForConfirmation"] = row.status == "draft" and diagnostics["readyForConfirmation"]
            return dict(proposalId=row.id, editRevision=row.edit_revision, historical=row.status == "confirmed",
                        **validation, **diagnostics)

    def confirm_proposal(self, proposal_id, request):
        with self.session.begin():
            reference, cycle, row = self._locked_proposal(proposal_id)
            if row.status != "draft":
                raise StoreError("PROPOSAL_ALREADY_CONFIRMED")
            self._expected(reference, cycle, request)
            self._fresh(reference, cycle, row)
            self._revision(row.edit_revision, request.expected_edit_revision, "STALE_PROPOSAL")
            stored = self._stored_snapshot(row)
            snapshot = self._snapshot(reference, cycle, DraftContent(events=stored.events, sittings=stored.sittings), stored.generation)
            validation = validate_snapshot(snapshot)
            if snapshot.generation and any(n.severity == "error" for n in snapshot.generation.notices):
                raise StoreError("GENERATION_INPUT_REVIEW_REQUIRED",
                                 notices=[n.model_dump(mode="json", by_alias=True) for n in snapshot.generation.notices])
            if not snapshot.sittings or not any(not e.excluded for e in snapshot.events):
                raise StoreError("EMPTY_PROPOSAL")
            if not validation.valid:
                raise StoreError("VALIDATION_FAILED", issues=validation.model_dump(mode="json", by_alias=True)["issues"])
            row.status, row.confirmed_at = "confirmed", now()
            row.snapshot = snapshot.model_dump(mode="json", by_alias=True, exclude={"sittings"})
            row.edit_revision += 1
            self.session.flush()
            cycle.current_proposal_id = row.id
            cycle.updated_at, cycle.updated_by = now(), self.actor
            return self._proposal_response(row)


    def preview_proposal(self, proposal_id, request, batch=False):
        """Validate/suggest unsaved form edits without saving a partial draft."""
        with self.session.begin():
            reference, cycle, row = self._locked_proposal(proposal_id, writable=False)
            if row.status != "draft":
                raise StoreError("PROPOSAL_IMMUTABLE")
            self._expected(reference, cycle, request)
            self._fresh(reference, cycle, row)
            self._revision(row.edit_revision, request.expected_edit_revision, "STALE_PROPOSAL")
            snapshot = self._snapshot(reference, cycle, request.draft, self._stored_snapshot(row).generation)
            if not batch:
                return self._diagnostics(snapshot)
            event = next((e for e in snapshot.events if e.code == request.code and not e.excluded), None)
            if event is None:
                raise StoreError("EXAM_NOT_FOUND", 404)
            if request.release_manual:
                # Explicit form action releases manual placements only in this
                # read-only search. Date/slot/room locks stay enforced.
                for rule in event.sitting_rules.values():
                    rule.manual, rule.manual_slot = False, None
                snapshot.sittings = [s for s in snapshot.sittings if s.code != event.code]
            try:
                placements = plan_exam_sittings(snapshot, event,
                    [request.preferred_date] if request.preferred_date else None)
            except GenerationLimit:
                raise StoreError("GENERATION_LIMIT_EXCEEDED", limit=Budget().limit) from None
            return dict(proposalId=row.id, editRevision=row.edit_revision,
                        suggestions=[s.model_dump(mode="json", by_alias=True) for s in placements])

    def import_browser_workspace(self, request):
        """One atomic opt-in copy into an empty store, never a silent merge.

        Browser confirmation/version/revision flags are not accepted. Historical
        placements become review drafts rebuilt against each cycle's inputs.
        """
        with self.session.begin():
            reference = self._reference(lock=True)
            self._revision(reference.revision, request.expected_reference_revision, "STALE_REFERENCE")
            if self.repo.cycles() or any(reference.document["reference"].get(key) for key in ("exams", "rooms", "mappings", "history")) or reference.document.get("imports"):
                raise StoreError("BROWSER_IMPORT_REQUIRES_EMPTY_STORE")
            identities = [(c.term, c.year) for c in request.cycles]
            if len(set(identities)) != len(identities):
                raise StoreError("DUPLICATE_BROWSER_CYCLE", 422)
            reference.document = dict(reference=request.reference.model_dump(mode="json", by_alias=True),
                                      imports=request.imports)
            reference.revision += 1
            reference.updated_at, reference.updated_by = now(), self.actor
            drafts = 0
            for incoming in request.cycles:
                cycle = PlanningCycle(id=f"{incoming.term.lower()}-{incoming.year}", term=incoming.term, year=incoming.year,
                                      inputs=incoming.inputs.model_dump(mode="json", by_alias=True), updated_by=self.actor)
                self.session.add(cycle)
                self.session.flush()
                for content in incoming.drafts:
                    notices = input_notices(CycleInputs.model_validate(cycle.inputs), request.reference)
                    snapshot = self._snapshot(reference, cycle, content, GenerationInfo(origin="browser-import", notices=notices))
                    self._save_proposal(reference, cycle, snapshot)
                    drafts += 1
            return dict(importedCycles=len(request.cycles), importedDrafts=drafts)
