# PR3: backend proposal generation

Baseline: `e5a157c2ce90edf9065315eaf493d2e65940c900` (main, merged PR #52).
At the PR3 increment, frontend cutover remained PR4. That caller migration is now
implemented in [the PR4 guide](frontend-planning-api.md); removal of the retired
TypeScript engine remains PR5.

## Ownership and algorithm

- `app/scheduling/generator/events.py`: reference-only event preparation,
  canonical shared identities, registrations/estimates and persisted overrides.
- `candidates.py`: enabled dates, ordered slot/room choices and room eligibility.
- `batching.py`: same-day batch sequence search, aggregate seats, up to three
  rooms per batched sitting, minimum feasible sitting count, 15-minute breaks.
- `proposal.py`: manual/locked placement retention, flexible placement repair,
  daily programme load ranking/rebalance, suggestions and structured pending reasons.
- `validator.validate_placement`: checks replacement candidates with the same
  availability/capacity/cohort/registration/lock modules as full validation.
  Missing *other* sittings do not block candidate search; full validation still
  checks completeness, unknown definitions and S05 after generation.
- `planning/service.py`: authoritative input loading, transactions, revisions,
  version allocation and immutable source/confirmed proposals. HTTP adapters
  only parse DTOs, apply existing authentication and invoke the service.

The pure core has no database, clock, random UUID or browser dependency.
This is a deterministic greedy scheduler, not a global feasibility solver:
no proposal/placement found is not proof that the input is unsatisfiable.
An entire flexible exam moves only when doing so reduces programme/day overload.
Manual and time-locked placements do not move; a room lock permits changing time
while preserving the room. A blocked saved lock remains visible for review.
Manual assignments consume resources even if current constraints invalidate them.
Automatic room batches use aggregate seats rather than equal attendance per batch.
Ordinary written sittings still use the existing adjacency/capacity rules.

Search is limited to 250,000 candidate evaluations per request, and at most
`min(20, number of configured slots)` generated sittings per exam. Exhausting the
budget raises `GENERATION_LIMIT_EXCEEDED`; it does not save a partial proposal
or consume a version. This is a work bound, not a wall-clock timeout.

## Generate a persisted draft

Authenticated admin:

```http
POST /api/planning/cycles/ws-2026/proposals/generate
Content-Type: application/json

{
  "expectedCycleRevision": 0,
  "expectedReferenceRevision": 1
}
```

The service reloads reference exams/rooms/mappings/history and cycle constraints,
registration counts/conflict pairs/decisions from PostgreSQL. There is no request
field for a browser-supplied snapshot, status, version or validation flag.
Each successful request creates a **new draft**, using the existing UUID,
per-cycle version, baseline and revision scheme. Nothing is auto-confirmed.
Generation does not require the optional legacy demo endpoints to be enabled.

To regenerate/rebase while preserving existing edits, specify the source:

```json
{
  "expectedCycleRevision": 1,
  "expectedReferenceRevision": 2,
  "previousProposalId": "<source-id>",
  "expectedPreviousEditRevision": 0
}
```

The two source fields must occur together. The source must belong to this cycle
and its edit revision must match. It may be an older draft or confirmed proposal;
its cycle/reference revisions may differ from the current ones because this is
an explicit rebase. New events/counts use the current database inputs. Source
metadata overrides follow the existing edit flags. The source is never edited.
Without a source, generation starts from reference data without previous edits.
The current confirmed proposal remains the new draft's baseline in either case.

The response contains the normal persisted proposal envelope (`id`, `cycleId`,
`version`, `editRevision`, `revision`, `referenceRevision`, `baselineId`, `status`,
`snapshot`, timestamps), plus:

| Field | Meaning |
| --- | --- |
| `validation` | Complete PR2 validator result, including actionable S05 warnings |
| `pending` | `{code, missingSittings, reason}` for incompletely placed active events |
| `notices` | Structured input review items, with `code`, `severity`, `params` |
| `readyForConfirmation` | Nonempty, complete, rule-valid and no blocking input notices |
| `evaluations` | Candidate evaluations used by this request |
| `changes` | `{code, number, before, after}` placement changes; missing side is null |

`snapshot.generation` persists engine version, source ID and input notices in the
existing JSONB snapshot. Evaluation counts and change previews are response-only.
Ordinary GET returns the stored envelope; call the existing validate endpoint to
get refreshed `pending`, `notices` and `readyForConfirmation` diagnostics.
No database migration or new Python/npm dependency is required.

Incomplete/empty input can produce a saved review draft with `readyForConfirmation`
false. This lets callers display missing input/room/duration diagnostics rather
than inventing an allocation. An empty proposal cannot be confirmed.

## Reference data policy and explicit differences from the old UI

1. Generator events come only from schedulable, numbered Reference Data records.
   Blank/whitespace-only exam numbers remain unchanged in Reference Data and
   produce `MISSING_EXAM_NUMBER` warnings. No synthetic numbers or guessed matches.
   Registration imports can later complete them through a separate reviewed flow.
2. Reference format `other` is excluded from generation. Parsing combined formats
   and classifying written/digital/schriftlich at import remains a separate task.
3. A positive unmatched registration yields a blocking `UNMATCHED_REGISTRATION`.
   `registrationDecisions[code].exam` cannot create an exam behind Reference Data.
   An explicit `included: false` decision dismisses that registration from scope.
   Otherwise add/match it in Reference Data, save the new revision and regenerate.
4. Previous events absent from current reference groups are not silently recreated.
   Unlocked removed events produce `ORPHANED_PREVIOUS_EVENT` warnings. If such an
   event has a manual/date/slot/room lock, generation fails atomically with
   `SOURCE_LOCKED_EVENT_MISSING_REFERENCE`, preserving the source/version counter.
   Restore/match the reference identity or explicitly revise the source's locks
   before retrying. This also applies when a mapping changes canonical identity.
5. PR2's whole-proposal completeness/normalization safeguards remain in effect.
   Parity tests cover 39 common scenarios; they are not a claim that every possible
   tie-break, legacy malformed input or intentionally changed policy is identical.
   Room-code ties use stable lexical ordering in Python.

These policies implement the agreed Reference Data boundary. Moving the Add Exam
button and updating import/validation UI remain future frontend changes.

Pending reason codes: `DURATION_MISSING`, `NO_ELIGIBLE_LABS`, `NO_ELIGIBLE_ROOMS`,
`NO_FITTING_SLOT`, `INSUFFICIENT_SEATS`, `MANUAL_PLACEMENT_REQUIRED`,
`CONSTRAINT_CONFLICT`. Reasons explain the unsuccessful search; validation issues
remain the detailed conflict authority. There are no translated messages or
lists of passed checks in this contract.

## Suggestions, validation and confirmation

Authenticated read-only suggestions (admins and testers):

```http
POST /api/planning/proposals/<id>/suggestions
Content-Type: application/json

{
  "expectedEditRevision": 0,
  "expectedCycleRevision": 0,
  "expectedReferenceRevision": 1,
  "code": "9870010",
  "number": 1,
  "preferredDate": "2027-01-21",
  "preferredSlot": "first",
  "preferredRoom": "M1.01",
  "rebalance": false
}
```

Returns `{proposalId, editRevision, suggestions}` with up to two distinct dates.
The proposal must be a fresh draft; manual sittings have no automatic suggestions.
Suggestions do not save or increment edit revision. A single-sitting suggestion
respects other sittings; it is not a request to move the entire batch sequence.

Continue using the existing persistent endpoints:

- `PUT /api/planning/proposals/{id}` saves a guarded manual edit.
- `POST /api/planning/proposals/{id}/validate` reloads the snapshot and validates.
- `POST /api/planning/proposals/{id}/confirm` checks current database revisions,
  edit revision and confirmed baseline, rebuilds authoritative constraints/rooms/
  registration counts/edges, and reruns full validation inside the transaction.

Generation review metadata is server-owned and survives manual PUT. A rule-valid
snapshot with unresolved input errors is still not confirmable; confirm returns
`GENERATION_INPUT_REVIEW_REQUIRED`. `validation.valid` alone never grants confirm.
S05 and missing-number warnings alone do not prevent confirmation. Confirmed
snapshots remain immutable. Stale source/current revisions reject with 409;
missing resources use 404, malformed requests 422, unauthenticated requests 401,
non-admin generation 403, database unavailable 503, following existing API policy.

## Verification

- Backend business tests cover all 39 shared fixtures, determinism/non-mutation,
  lock retention, pending reasons, reference-only input policy and search budget.
- Real TypeScript/Python bridge compares prepared events, count sources, cohorts,
  locks, batching, exact placements and conflict graph for 39 common scenarios.
  Existing validator parity tests and all original frontend tests remain enabled.
- PostgreSQL tests cover generation → validation → confirmation, cross-session
  persistence, immutable sources, rebase, missing/foreign/stale source, rollback,
  input review blockers, manual edits, archived cycles, authorization, baseline
  changes and concurrent version allocation. CI already provisions PostgreSQL.

Run from the repository root with the backend virtual environment activated:

```sh
(cd backend && python -m pytest -q)
(cd frontend && npm test && npm run build && npm run lint)
```

Set `TEST_DATABASE_URL` to a **disposable** PostgreSQL database whose name ends in
`_test` to run integration tests. Never use the live Supabase project as a test DB.
Without it, integration tests skip. Optional real study-plan PDF tests still need
`STUDY_PLAN_PDF_DIR`. Recorded local validation uses Python 3.12 and PostgreSQL 16;
remote CI's Python 3.14 result must be checked on the actual PR.

Recorded results for this increment: **380 backend tests passed, 23 optional PDF
tests skipped** with PostgreSQL; **330 passed, 73 skipped** without the test DB;
**167 frontend tests passed**, including 39 new generator parity cases. Frontend
build and lint pass. The existing Vite chunk-size and TestClient deprecation
warnings remain; no application frontend bundle change is included here.
