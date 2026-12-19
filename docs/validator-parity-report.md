# PR2: Validator migration and parity completion

- Code baseline: `23af661865455ef7318d33f8555e7eb3b44abaf4` (merged PR #51).
- Date: 2026-12-19.
- Status: Backend validator migration implemented; frontend callers still transitional.

## Delivered scope

`validator.py` now orchestrates pure rule modules instead of containing every
check. Existing error codes/reasons and whole-proposal safeguards remain intact.

| Module under `backend/app/scheduling/rules/` | Responsibility | Backend tests |
| --- | --- | --- |
| `availability.py` | H02, H03, H07, enabled days, date/room/examiner blocks | `test_availability.py` |
| `capacity.py` | H08/H11, seats, room adjacency/count, duration, existing batch spacing H06/H10 | `test_capacity.py` |
| `cohort.py` | H15 regular cohort/day and H16 exact 30-minute threshold | `test_cohort_rules.py` |
| `registration.py` | H20 student edges and historical-source flag | `test_registration_conflicts.py` |
| `locks.py` | Fixed date/slot/room and manually managed slot snapshots | `test_locks.py` |
| `shared_exams.py` | Scoped mapping chains, canonical identities, registration counts/edges | `test_shared_exams.py` |
| `references.py` | Unknown/duplicate references, excluded and missing active sittings | `test_references.py` |
| `advisories.py` | S05 daily programme warning, counting each exam once | `test_advisories.py` |
| `context.py` | Read-only indexes and pair/time helpers used by the above rules | Existing scenarios plus shared parity fixtures |

Tests under the scheduling directory retain the original independent PR1
business scenarios, split into the corresponding files. No API/persistence imports
are introduced into rule modules. `validate_snapshot(snapshot)` remains the common
entry point used by both stateless validation and persistent confirmation.

### Stable errors and actionable warnings

`ValidationIssue.severity` now supports `error`, `warning`, `information`.
Currently this increment emits errors and S05 warnings only. `valid` means there
are **no error-severity issues**. A daily programme target warning can be displayed
without preventing staff confirmation. Tests verify this through the real
PostgreSQL confirmation endpoint. No passed checks or generic informational
messages have been added to the validation dropdown/API output.

S05 uses `reason: daily_programme_target` and structured parameters `date`,
`program`, `eventCodes`, `actual`, `target`. It counts each active event once per
day regardless of its number of sittings. Existing H-codes and reasons are stable.
Consumers must inspect `valid` or severity, not reject every non-empty issues list.

## Actual cross-language comparison

The shared source is `backend/test/fixtures/validator-parity.json`:

| Scenario class | Count | Real frontend functions | Real backend code |
| --- | --- | --- | --- |
| Placement/soft rules | 76 | `sittingProblems`, `proposalAdvisories` | `validate_snapshot` |
| Configuration validity | 9 | `constraintsError` | Pydantic `Constraints` |
| Shared exams | 12 | `sharedCode`, `registrationIssues`, reference grouping and registration results from `generateProposal` | `rules/shared_exams.py` |

`frontend/test/validation-parity.test.mjs` loads the **actual TypeScript source**
through Vite and invokes a JSON bridge into the **actual Python implementation**.
Both receive the same fixture inputs. Python-only pytest scenarios also pin the
expected error/warning families and validity, so changing both implementations
cannot silently change the intended business outcomes.

Normalization compares semantic rule families, error/warning severity and validity.
It removes English wording and per-sitting duplication. The legacy generic
unavailability string corresponds to either structured H03 examiner-unavailability
or UNAVAILABLE date/room issues. Its combined invalid-reference string corresponds
to structured UNKNOWN_REFERENCE/INVALID_SITTING. H06/H10 combined text is mapped to
the exam's type. Pair-key association and structured parameters have separate
backend unit tests. Every unknown legacy message fails the parity test instead
of being silently ignored.

### Recorded differences

92 scenarios match directly. Five placement scenarios exercise previously agreed
backend safeguards with explicit separate expected results:

| Fixture ID | Difference |
| --- | --- |
| `unknown-room` | Whole-proposal validation also reports the unresolved active sitting. |
| `duplicate-rooms` | Whole-proposal validation also reports the unresolved active sitting. |
| `unscheduled-active-event` | A per-sitting frontend loop has no row to inspect; backend reports missing sitting. |
| `excluded-sitting` | Backend explicitly rejects a placement belonging to an excluded event. |
| `cohort-normalization` | Backend trims/normalizes programme and semester labels before H02/H15. |

These fixtures assert both actual results. Their difference categories are
allowlisted; there is no generic skip or blanket acceptance of mismatches.
Additional schema hardening (invalid dates, duplicate identities, bad counts)
continues to be tested at the backend boundary. Blank imported exam numbers remain
unresolved; shared grouping does not fabricate or merge blank identifiers.

## Shared-exam resolution in the persistent workflow

Shared mapping semantics preserve the current frontend behavior:

- Follow the first link for the current code. An inactive scoped link stops the
  chain; a later link for the same source does not silently override it.
- Programme/SPO-scoped links require both reference endpoints.
- Cycles terminate and return the original code, preserving existing fallback
  semantics; mapping editing/import review still rejects cycles in its own flow.
- Collapse A → B → C to C for counts and registration conflict edges.
- Count each distinct source code once even when it occurs in multiple programmes.
  If the canonical target exists only in registrations, its count has priority.
- Drop a student conflict edge within the same canonical exam; preserve undirected
  external edges and unknown external codes for review.
- Retain explicit manual counts and historical/current registration source labels.

The persistent service now uses these rules when creating/updating/revalidating
stored snapshots. A draft event must already use its canonical code; an alias
returns HTTP 409 `NON_CANONICAL_EVENT` with `eventCode` and `canonicalCode`, without
allocating a version or modifying saved data. Locks/placements are not silently
renamed or merged. No migration or database table change is required.

A stateless authenticated helper is added:

```http
POST /api/scheduling/resolve-shared-exams
```

```json
{
  "reference": {
    "exams": [{"code": "A"}, {"code": "B"}, {"code": "C"}],
    "mappings": [{"code": "A", "sharedCode": "B"}, {"code": "B", "sharedCode": "C"}]
  },
  "codes": ["A", "B", "C"],
  "registrations": {"A": 10, "B": 5},
  "conflictPairs": [["A", "B"]]
}
```

The result contains canonicalCodes A/B/C → C, groups C → [A,B,C],
registrationCounts C → 15, registrationConflicts `{}`, and unmatchedCodes `[]`.
The helper resolves identities/registrations; it does not construct an event's
examiner/cohort/format metadata, generate placements or change persisted inputs.
The persistent service reads its reference from PostgreSQL, never from this
client-supplied helper request.

## Existing frontend scenario inventory

All existing frontend tests remain and pass. The validator portions of the planner
scenarios are covered as follows; generator assertions stay visible for PR3.

| Existing `planner-mvp.test.mjs` scenario | PR2 coverage / remaining owner |
| --- | --- |
| simultaneous compulsory / cohort / programme gaps | `h02-*`, `h15-*`, `h16-*` fixtures; separate backend rule tests |
| additional examiner overlap / unavailable | `h03-*`, `block-examiner-*` |
| room type and all split rooms | `h08-*`, `h11-*`, `h07-*`, `capacity-*`, `block-second-room` |
| same-day batches and 15-minute breaks | `batches-*`, `batch-next-day` |
| cross-programme student clashes | `h20-*` |
| shared-exam chain / internal co-registration | `shared-chain`, `shared-sums-distinct-members`; single placement generation remains PR3 |
| S05 counts one exam once | `test_s05_counts_an_exam_once_even_with_multiple_sittings` plus S05 fixtures |
| spread existing exams / preserve locks | Lock checks migrated; spreading and suggestions remain PR3 |
| historical import reuse / clear obsolete counts | Shared count/source rules tested; regeneration/previous-estimate behavior remains PR3 |
| delete selected confirmed schedule / next version | Store/UI lifecycle, not placement validation; persistent versions already covered by PR #51; frontend archive/delete integration remains later |
| 127 students / two approved labs | `programming-127-two-labs`; suggestion search remains PR3 |
| uneven lab attendance / same-day spacing | `uneven-labs-three-sittings`, `batches-*`; automatic room assignment remains PR3 |
| three labs before adding sittings | `digital-three-labs`; automatic batch sizing and unscheduled explanations remain PR3 |
| parallel written rooms / additional sittings | `written-parallel-three-rooms`, `capacity-*`; candidate allocation remains PR3 |
| historical H20 explanation | `h20-true` plus structured historical flag tests |
| ignored shared exams / missing registered exams | Excluded placement and canonical counts checked; event construction/decisions remain PR3 |
| explicit BZV audit rows | Registration review/import UI, retained frontend test |

The other frontend suites cover i18n and import selection/undo UI. They are retained
under the agreed exception for UI tests and are not represented as scheduling
engine migration work.

## Verification and next gate

Run backend tests from the activated backend environment; PostgreSQL integration
uses the same disposable TEST_DATABASE_URL configuration introduced by PR #51.
Run `npm test` from `frontend/` with that Python environment activated, or set
`PYTHON` to its Python executable. The frontend CI now installs Python/backend
dependencies so it can perform the real cross-language test. Backend pytest does
not require Node. After frontend engine deletion in PR5, remove this transitional
bridge and its frontend Python setup; keep the backend business fixtures/tests.

Verified locally with Python 3.12.16, PostgreSQL 16.2, Node 24.24.0:

- Backend: **295 passed, 23 skipped** (existing external PDF fixture skips).
- Frontend: **128 passed**, including **97 parity scenarios** and all 31 original tests.
- Frontend production build and lint: passed.
- Patch application against the clean `23af661` baseline: passed.

The UI is still using its existing local engine. The next implementation stage is
PR3 (backend generator/event preparation, candidates, batching, rebalance and
unscheduled explanations); PR4 switches UI callers, and PR5 deletes the legacy
frontend engine. This report does not mark those stages complete.
