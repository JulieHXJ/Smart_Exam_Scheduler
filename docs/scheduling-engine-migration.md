# Scheduling engine migration

Baseline: GitHub `main` at `548e4e7`, after PR #49.
Decision: [ADR 0008](decisions/0008-backend-scheduling-engine.md).

## Five engine PRs and the added database prerequisite

The original five migration stages remain the plan. PR1 now includes the contract
**and the explicitly agreed core validator parity foundation**. Persistence is
an additional prerequisite, not a replacement for the cleanup PR.

| Order | PR | Scope / acceptance | Status |
| --- | --- | --- | --- |
| 1 | `feat/backend-validator-parity` | Snapshot models, pure core validator, authenticated validate endpoint, backend tests and these documents. Keep existing UI, generator, legacy API and storage behavior. | Implemented in this change; frontend still uses its existing validator. |
| after 1, before frontend switch | `feat/persistent-planning-store` | Supabase PostgreSQL behind FastAPI; Alembic; repositories/services; persist cycles, reference data, registrations, room blocks, proposals, sittings, versions and revisions. Cross-session/restart and concurrent revision tests. | Implemented in the persistence follow-up; frontend integration still pending. See [persistent store](persistent-planning-store.md). |
| 2 | Validator migration/parity completion | Complete remaining business scenarios and shared-exam canonical resolution; compare old/new results using fixtures before switching callers. Organize rule modules as coverage grows. | Implemented in PR2: modular rules, shared-exam resolution, S05 and 97 cross-language scenarios. See [parity report](validator-parity-report.md). |
| 3 | Backend proposal generator | Move candidate generation, room selection/batching, proposal generation, rebalance/daily programme target and unscheduled explanations. Use reference data as generator input. Confirm reloads, revalidates and checks revision. | Implemented in PR3; see [generator contract](backend-proposal-generator.md). Frontend remains transitional. |
| 4 | Frontend API consumer | UI edits inputs and displays backend proposals/issues. Manual edits call validate; loading/error handling; server revisions and confirmation. Remove browser authority over persisted state. | Implemented in PR4; see [frontend API migration](frontend-planning-api.md). |
| 5 | Remove old frontend engine | All frontend scheduling scenarios have backend business tests; parity passes; no business rule/generator imports from `scheduling.ts`; backend pytest is the scheduling correctness gate; API tests cover generate → validate → confirm → stale rejection. | Pending. |

Do not remove `sittingProblems`, `generateProposal`, `suggestPlacements`,
`planExamSittings`, `suggestRoomSittings`, or `unscheduledReason` in PR1. Do not
change the legacy demo `app/validator/schedule.py`, generator or confirm API.
Frontend translation, import-selection UI, undo UI and form checks can remain.

## PR1 contract

Implementation:

- `backend/app/scheduling/models.py`: Room, ExamEvent, Sitting, Constraints,
  ConstraintBlock, ProposalSnapshot, ValidationIssue and ValidationResult.
- `backend/app/scheduling/validator.py`: pure `validate_snapshot(snapshot)`.
- `backend/app/api/scheduling.py`: HTTP endpoint only; auth registered in router.
- `backend/test/scheduling/`: domain fixtures and unit scenarios.
- `backend/test/api/test_scheduling_api.py`: authentication, status codes, output
  contract and request/demo-store non-mutation.

Request: send the current proposal JSON directly to
`POST /api/scheduling/validate` with the normal session cookie. Metadata such as
`id`, `version`, `createdAt`, `revision`, tags and UI edit flags is accepted but
ignored by this stateless operation. It does not save, approve or confirm data.

Example issue (pair keys refer to `code:number`, not array positions):

```json
{
  "valid": false,
  "issues": [{
    "code": "H03",
    "reason": "examiner_overlap",
    "severity": "error",
    "sittingKeys": ["9870010:1", "9872050:1"],
    "params": {"examiners": ["dr test"]}
  }]
}
```

PR1 returned errors only. PR2 adds actionable S05 warnings; `valid` now means no error-severity issues. No passed checks or generic informational success
messages are returned. PR2 ports the S05 daily-load warning; generic registration-source information remains omitted to avoid UI noise. `valid` describes the
submitted snapshot under the rules covered here, not the current persisted
state, completeness of input registrations, or the safety of a future confirm.

## Rule tracking

All rows below are **backend covered, frontend still transitional**. The domain
tests now live in independent `backend/test/scheduling/test_*.py` modules (see the PR2 report). They run automatically
under the existing backend pytest CI job; no new CI configuration is needed.

| Rule/check | Stable code | Business tests |
| --- | --- | --- |
| Compulsory programme overlap | H02 | `test_h02_compulsory_overlap` |
| First/second examiner overlap, normalized names | H03 | `test_h03_second_examiner_overlap_normalizes_names` |
| Examiner unavailable, whole day or selected slot | H03 | `test_h03_examiner_block` |
| Written / digital room suitability | H08 / H11 | `test_room_type` |
| Regular compulsory cohort on same day, repeater exemption | H15 | `test_h15_same_cohort_day_even_without_time_overlap` |
| Programme minimum gap, actual exam duration, 30 min allowed | H16 | `test_h16_minimum_programme_gap_uses_duration` |
| Student registration overlap, historical flag | H20 | `test_h20_one_sided_pair_is_undirected`, `test_h20_counts_alone_do_not_invent_student_conflicts` |
| All assigned rooms overlap; actual exam end | H07 | `test_h07_checks_all_rooms_and_actual_exam_end` |
| Seats, split room adjacency, attendance remainder | CAPACITY / ROOM_ADJACENCY | `test_capacity_adjacent_split_and_remainder` |
| Existing digital/batched placement total seats and allowed rooms | CAPACITY / ALLOWED_ROOM | `test_capacity_digital_total_not_equal_per_sitting` |
| Date / room block | UNAVAILABLE | `test_unavailability` |
| Unknown exam/slot/room; distinct rooms; number; exam days | UNKNOWN_REFERENCE / INVALID_SITTING / EXAM_DATE | `test_invalid_references_and_placements` |
| Excluded and missing active sittings | EXCLUDED_EXAM / UNSCHEDULED_SITTING | `test_excluded_and_missing_sittings` |
| Date/slot/room/manual slot locks | FIXED_DATE / FIXED_SLOT / FIXED_ROOM / MANUAL_SLOT | `test_fixed_and_manual_locks_from_json_keys` |
| Same-exam sitting order, day, 15-minute gap | H06 / H10 | `test_multiple_sittings_gap` |
| Duplicate identities, malformed clock/date/count/config | HTTP 422 | `test_malformed_snapshot_is_rejected` |

`ROOM_COUNT` rejects more than two rooms for a non-batched written sitting;
`DURATION` rejects zero duration; `SLOT_DURATION` rejects a duration that exceeds
the slot. Unknown block, lock, allowed-room and conflict-graph references are
reported as `UNKNOWN_REFERENCE`. These helpers validate existing placements;
PR1 does not generate room batches or migrate any generator algorithm.

### Explicit boundary differences from per-sitting frontend checks

- A complete proposal response also reports missing/excluded/out-of-range
  sittings. Duplicate event/room/sitting identities and invalid slot/period
  templates are rejected at the schema boundary instead of choosing a first match.
- A conflict is returned once per pair with both keys, rather than duplicated
  English strings per sitting. H20 treats either direction of an imported pair
  as a conflict. Programme/cohort names are trimmed and normalized for comparison.
- Validation still uses exam duration for overlap (not the whole slot), includes
  both assigned examiners, and applies all-day blocks when slotId is empty.
- PR1 expects already-resolved event identities. PR2 supplies scoped shared-code
  resolution and canonical registration counts/edges; full event construction is PR3. Missing imported exam numbers must not be synthesized merely
  to satisfy snapshot event identity: use a distinct stable internal identity
  in the future import/model migration.

These are intentional contract hardening decisions. PR2 adds the checked-in validator fixture parity gate. Full generator/event-preparation
coverage remains a gate for the later UI switch.

## Department Admin feedback / later implementation

Recorded 2026-12-18; documentation only in PR1.

| Requirement | Agreed behavior / acceptance | Follow-up |
| --- | --- | --- |
| Missing exam numbers | Keep exam_number empty; do not fabricate one or block import. Often electives cannot be identified at semester start. Complete/match from final registration data later, with ambiguous matches requiring confirmation. Internal identity must remain distinct from an absent exam number. | Study-plan/registration import and data-model work |
| Add exam | Move from Planning to **Reference Data**, supporting manually entered exams from other programmes and recording origin/programme/SPO. Generator selects from reference data. This supersedes the earlier suggestion to place it in the Planning exam list. | Reference Data UX + generator integration |
| Mixed assessment formats | Inspect the components of a combined assessment. If none is written/digital/schriftlich (or another confirmed schedulable written equivalent), classify as **excluded**, distinct from ready, needs-review and BZV. Retain source/audit traceability; do not put it into manual review or delete it. | Study-plan import |
| Excel then PDF | Export confirmed schedule data to Excel; use the actual columns/order from the supplied current/historical exam timetable; then provide the PDF presentation. Include cycle, version, generation timestamp. | Export PR; verify original workbook/header source before implementing. The share transcript does not contain those columns, so none are invented here. |
| Validation dropdown | Remove passed checks and noisy generic messages; display actionable conflicts/warnings. Do not add a list of successful checks. | Planning UI |

These product follow-ups are separate from the five engine migration PRs unless
explicitly included in a later scoped PR. PR1 does not implement their UI/import
or export behavior.

## Deployment follow-up checklist

- [ ] Create Supabase project and verify current provider limits.
- [ ] Configure SSL-enabled PostgreSQL DATABASE_URL on Render server only.
- [ ] Run existing and new Alembic migrations; replace demo stores with services.
- [ ] Persist reference/cycle/registration/proposal data, versions and revisions.
- [ ] Restrict seeds to development; test restart and cross-session persistence.
- [ ] Make confirmation transactional with revalidation/revision rejection.
- [ ] Keep FastAPI as sole API/auth/rules boundary; no Supabase browser client.

PR1 verification command from the repo root:

```sh
cd backend
python -m pytest -q
```

PR1 does not require PostgreSQL, Supabase credentials or a frontend build.

Recorded verification for this increment: Python 3.12.16 with the repository's
pinned FastAPI/Pydantic requirements; backend suite **153 passed, 23 skipped**.
All 62 new scheduling/API cases pass. The 23 existing structure checks require
external real study-plan PDFs (`STUDY_PLAN_PDF_DIR`), absent from this checkout.
The existing CI runs Python 3.14; its remote result is not claimed here.


## Persistence prerequisite update (after PR #50)

Implemented the additive PostgreSQL planning store, transactional revision/baseline
checks, immutable confirmed snapshots and real-PostgreSQL CI coverage. See
[persistent-planning-store.md](persistent-planning-store.md) for table/API design,
JSONB snapshot rationale, Supabase/Render rollout and remaining migration gates.
The new Supabase project has been created and its local SELECT 1 test passed;
this code has not been applied to that live database by the assistant. The
frontend still uses localStorage. At the persistence stage, canonical mapping was
pending; the PR2 update below completes reference identity/count/edge resolution.
Backend event generation and the frontend API-consumer stage remain pending.

PR #50 included the backend code and tests. This checklist and ADR 0008 were
subsequently committed on the persistence branch in `1a5ad4a`; this persistence
change updates those existing documents.


## PR2 completion (baseline 23af661, after PR #51)

Backend rules are modular, shared-exam counts/conflicts are canonicalized in the
persistent snapshot service, S05 is a non-blocking warning, and a real
TypeScript/Python bridge verifies 97 shared scenarios with five explicit safeguard
differences. The original 31 frontend tests still pass. See
[validator-parity-report.md](validator-parity-report.md) for rule ownership,
scenario inventory, expected differences, API examples and verification evidence.
The next stage is PR3; frontend source-of-truth switching and deletion remain
PR4/PR5 respectively. No Supabase migration is needed for this change.


## PR3 generation (baseline e5a157c, after PR #52)

Backend event preparation, candidate selection, same-day room batching, repair,
load rebalance, pending reasons and suggestions now use the shared rule modules.
The persistence service reads only authoritative database inputs and creates a
new draft/version; it preserves source proposals and protects revision/baseline
checks. Generated input-review blockers survive manual edits and prevent confirm.
Reference-only generation follows the agreed Add Exam boundary; blank numbers and
non-written records are not synthesized into events. A missing locked source
identity rejects generation atomically. See [the full PR3 contract](backend-proposal-generator.md).

The existing JSONB snapshot stores generation provenance; no Alembic migration is
needed. FastAPI remains the sole API/auth/rules boundary over Supabase PostgreSQL.
The deployed frontend still uses its existing localStorage/TypeScript workflow
until PR4. Do not delete the frontend generator yet. Product import/export/Add Exam
and validation-dropdown follow-ups remain separately tracked above.


## PR4 frontend API consumer

Reference/import data, cycle inputs, proposals and confirmations now use the
persistent APIs. Generation and rule checks have no live frontend implementation;
React renders structured backend results. Revisions, session cleanup, explicit
retry and failed-save form retention protect the UI from stale responses.
Add Exam lives in Reference Data, validation shows actionable issues only, and
archive replaces browser-only deletion of authoritative history. Old browser data
has an opt-in atomic copy/backup flow. See [the full guide](frontend-planning-api.md)
for the PR3 dependency repair, migration semantics, read-only demo scope and tests.
PR5 removes the retired engine/local-store test harness after these gates pass.
