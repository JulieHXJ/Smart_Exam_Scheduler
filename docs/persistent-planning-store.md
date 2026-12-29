# Persistent planning store: Supabase PostgreSQL behind FastAPI

Code baseline: `2d2d1a0` (`main`, merged PR #50), plus the two agreed
architecture/migration documents committed on the user branch as `1a5ad4a`. This is the persistence prerequisite
after backend validator parity foundation, before the frontend authority switch.

## What this change provides

- PostgreSQL reference/cycle/proposal/sitting state behind authenticated FastAPI
  endpoints under `/api/planning`.
- Alembic `0003` adds four tables, an **empty** reference singleton and no demo
  records. Existing reference migrations `0001`/`0002` are retained.
- Transactional edits with expected revisions, row locks, immutable confirmed
  proposals, historical snapshots and monotonic proposal version allocation.
- Confirmation reloads saved data, checks current cycle/reference/edit revisions
  and baseline, then runs the PR1 validator in the same transaction. Browser
  `valid`, version, confirmation status and timestamps cannot be submitted.
- Reference rooms, cycle constraints and registration conflict edges come from
  persisted server state, not the draft request. Known direct registration counts
  override non-manual event counts. Explicit manual counts remain supported.
- Owner/admin writers and authenticated tester readers use the existing email
  OTP/auth system. Supabase supplies PostgreSQL only. Data API is disabled in the
  newly created Supabase project; no Supabase browser SDK or Auth is added.
- SQLAlchemy-created planning tables enable RLS and revoke PUBLIC/anon/
  authenticated table access. The current server connection is the table owner
  (`postgres` via Session pooler); a different restricted DB role needs explicitly
  designed grants/policies, not browser credentials.

## Scope and compatibility

**The existing React workspace still uses localStorage.** Applying this patch,
setting DATABASE_URL and migrating the database does not automatically move its
existing browser data into PostgreSQL or make the current UI use these APIs.
The frontend API-consumer PR will add that integration and an explicit, reviewed
migration/import of existing browser state. Keep those browser records intact.

Generation and complete reference-to-event construction,
Department Admin import classification, Add Exam UI and exports are not migrated
here. The new proposal-create endpoint **saves an admin-supplied manual draft**;
it does not generate a timetable or prove that every required reference exam is
present. Its event identities must already be canonical. PR2 now resolves shared mapping chains and canonicalizes registration counts
and conflict edges from persisted reference data. Unmatched canonical conflict
codes remain validation issues. Non-canonical draft event codes return 409
`NON_CANONICAL_EVENT`; use the stateless shared-resolution helper to inspect the
canonical code before preparing a draft. Persisted confirmation enforces the PR1 rules over that snapshot, not
an unimplemented full reference-to-events generation guarantee.

Legacy `/api/planning-cycles`, `/api/proposals`, `/api/rooms` and the mock
`/api/exams`, `/api/students`, `/api/registrations` endpoints use a different demo
contract. They are disabled by default (404 `DEMO_API_DISABLED`), and only enabled
with `ENABLE_DEMO_API=true` for local demonstration/regression tests. Do not enable
that variable on Render. No current frontend source calls those legacy routes.
The stateless `/api/scheduling/validate`, authentication and file-preview/import
APIs remain available. Neither legacy in-memory stores nor old normalized import
CLI tables are silently synced into the new workspace store.

OTP challenges/sessions remain process-local. Data survives backend restarts;
users may need to sign in again after a restart. Keep the existing single-worker
Render configuration until shared authentication storage is implemented.

## Storage decision

The old ORM reference models cannot represent all current frontend fields (tags,
scoped mappings, mixed review/audit metadata, arbitrary programme values, manual
flags and room-batch settings). Writing directly into them now would lose data
and prematurely mix the import/generator migrations into persistence.

| Table | Relational columns | JSONB content |
| --- | --- | --- |
| `planning_reference` | Singleton ID, global reference revision, update time/actor | Complete typed reference data plus import history/undo/audit records |
| `planning_cycles` | ID, term/year uniqueness, revision, next version, archive flag, current proposal FK | Constraints including availability blocks, registrations/details/source/decisions/import undo metadata |
| `planning_proposals` | UUID, cycle FK, unique cycle/version, edit/cycle/reference revisions, baseline FK, status, timestamps/actor | Complete proposal domain snapshot (rooms/events/constraints/registration graph), excluding sittings |
| `planning_sittings` | Proposal FK + exam code + sitting number primary key | One typed placement with date, slot and up to three rooms |

Snapshots are an explicit transitional persistence design, not fake normalized
reference rows. They preserve available data while the generator and rules move.
Later relational normalization must include a migration and round-trip tests; it
must not drop source metadata or map missing exam numbers to fabricated codes.
Missing imported exam numbers remain empty and distinct records are preserved.
Stable internal reference IDs remain part of the future import/model work; a
draft event still requires its own non-empty identity.

Each reference write replaces the full reference+imports aggregate and increments
its revision. Each cycle input write replaces the complete inputs aggregate and
increments cycle revision. Clients must GET the full current aggregate, edit it,
and send the revision received; partial PUT bodies are not patches. Reference
writes stale all existing drafts; cycle input changes stale that cycle's drafts.
Draft placement edits increment only the proposal's edit revision. Creating a
proposal allocates its server-owned version even if the draft is later invalid.
Confirming changes the cycle baseline, so a parallel draft cannot also confirm
against the old baseline. Confirmed snapshots are never modified by later edits.
Cycles can be archived; no destructive delete endpoint is introduced.

Writes lock the singleton reference row, then the cycle, then the proposal. This
simple lock order serializes writers consistently, including confirmations versus
reference edits. It is suitable for the current small staff group; future higher
write concurrency can replace it with a finer lock strategy while retaining the
same revision/transaction tests. This is database coordination, not a Python
process lock.

## Apply locally and migrate the new Supabase project

Your `backend/.env` already passed the SELECT 1 connection test. Keep its actual
credentials private; no real connection string is included in this repository.

From the repository root on `feat/persistent-planning-store`, apply the supplied
patch and run tests. Once the code is applied, in the activated backend venv:

```sh
cd backend
python -m pip install -r requirements.txt
python -m alembic upgrade head
python -m alembic current
python -m app.planning.check_database
```

Expected Alembic version is `0003`. The read-only check prints
`Planning store ready` and the reference revision. On this fresh Supabase project,
reference revision starts at 0 and the planning tables contain no sample cycles.
`upgrade head` runs 0001 → 0002 → 0003 on an empty database. It does not import your
local browser records. Table definitions belong in Alembic, not manual Dashboard
creation. Do not run `alembic stamp` to skip migrations.

The connection format for SQLAlchemy/psycopg is:

```dotenv
DATABASE_URL=postgresql+psycopg://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres?sslmode=require
ENABLE_DEMO_API=false
```

Copy the actual host and user from Supabase Connect → Session pooler. Reserved
password characters must be percent encoded. Database credentials are distinct
from Supabase API keys. Do not put this URI into React/VITE variables.

Database migrations are additive here. The tested downgrade is only for a
**disposable test database**: downgrading 0003 removes its planning data.

## Render deployment

1. Merge this PR after review and passing CI. The Docker image now includes
   `alembic.ini` and `migrations/` in addition to the application.
2. In Render's backend service environment, set DATABASE_URL to the same Supabase
   Session pooler PostgreSQL URI with SSL; leave ENABLE_DEMO_API false.
3. Run `python -m alembic upgrade head` once using this code against that database.
   You can do this from your local backend with the same DATABASE_URL before
   deploying if your Render plan has no shell/pre-deploy step.
4. Redeploy and use the existing login plus `/docs` to inspect `/api/planning`.
   New planning routes read/write PostgreSQL; old demo routes remain disabled.

No network allowlists, paid add-ons or Supabase Auth changes are introduced by
this patch. No external Supabase or Render resource was changed while producing
it. Provider settings and the live Supabase migration must be applied by you.

## API contract

All routes below are prefixed with `/api/planning`. Existing session cookies are
required. All mutation routes require admin. Testers may GET and validate.
Errors use `detail: {code, ...params}`; outdated writes return HTTP 409.

| Method | Path | Purpose |
| --- | --- | --- |
| GET / PUT | `/reference` | Read or replace reference data + import records |
| GET / POST | `/cycles` | List summaries / create a cycle without generating a proposal |
| GET / PUT | `/cycles/{id}` | Read full cycle + proposals / replace cycle inputs |
| POST | `/cycles/{id}/archive` | Archive without deleting historical proposals |
| POST | `/cycles/{id}/proposals` | Persist manually prepared events + sittings as a new draft |
| GET / PUT | `/proposals/{id}` | Read / edit a mutable draft with edit-revision check |
| POST | `/proposals/{id}/validate` | Validate stored draft against current inputs, or historical confirmed snapshot |
| POST | `/proposals/{id}/confirm` | Reload, reject stale revisions/baseline, revalidate, atomically confirm |

Reference PUT body:

```json
{
  "expectedRevision": 0,
  "reference": {"exams": [], "rooms": [], "mappings": [], "history": []},
  "imports": []
}
```

Cycle POST body (inputs also accept registration details/decisions/import audit):

```json
{
  "term": "WS", "year": 2026,
  "inputs": {
    "constraints": {
      "periods": [{"start": "2027-01-21", "end": "2027-01-22"}],
      "weekdays": [4, 5],
      "slots": [{"id": "first", "start": "09:00", "end": "10:00"}],
      "blocks": []
    },
    "registrations": null,
    "registrationConflicts": []
  }
}
```

Cycle ID is server-generated as `ws-2026`; duplicate term/year returns 409. Cycle
PUT takes `{expectedRevision, inputs}`; archive takes `{expectedRevision}`.

Proposal POST takes:

```json
{
  "expectedCycleRevision": 0,
  "expectedReferenceRevision": 1,
  "draft": {
    "events": [{"code": "A", "duration": 60, "students": 25,
                "digital": false, "sittings": 1, "excluded": false}],
    "sittings": [{"code": "A", "number": 1, "date": "2027-01-21",
                  "slotId": "first", "room": "M1.01"}]
  }
}
```

This presumes current reference revision 1 contains M1.01 and cycle revision 0
has the illustrated slot/date. The response wraps domain data in `snapshot` and
includes server UUID/version/editRevision/revision/referenceRevision/status.
Proposal PUT uses the same body plus `expectedEditRevision`. Invalid domain drafts
may be saved so staff can repair them; malformed shapes are HTTP 422.

Confirm takes only these guards, **never a new snapshot or valid flag**:

```json
{"expectedEditRevision": 0, "expectedCycleRevision": 0, "expectedReferenceRevision": 1}
```

`VALIDATION_FAILED` includes structured issues. Empty proposals cannot confirm.
`STALE_REFERENCE`, `STALE_CYCLE`, `STALE_PROPOSAL`, `BASELINE_CHANGED` require a
reload/rebase/new draft. A confirmed proposal is immutable. Dates/times use the
PR1 format, timestamps serialize in UTC. All frontend integration is still pending.

## Verification

The existing backend CI now starts PostgreSQL 16 and supplies TEST_DATABASE_URL.
Each integration run creates a private random schema in a disposable database,
runs the **real Alembic migration chain**, and cleans up only that schema.
The database name must end in `_test`. Never use the Supabase deployment URI as
TEST_DATABASE_URL. pgserver was only a local test runner dependency; it is not an
application dependency and is not required in GitHub CI.

With a disposable local PostgreSQL test database:

```sh
cd backend
TEST_DATABASE_URL='postgresql+psycopg://USER:PASSWORD@127.0.0.1:5432/smart_exam_test' python -m pytest -q -rs
```

Without TEST_DATABASE_URL, database integration scenarios skip; contract and
existing unit tests still run. Database coverage is mandatory in CI.

Verified locally with Python 3.12.16 and PostgreSQL 16.2: **183 passed, 23 skipped**.
All 30 new tests pass, including concurrent edits, concurrent version allocation,
double confirmation, cross-process durability, metadata round trips, migration
upgrade/downgrade/re-upgrade, permissions, stale revision/baseline rejection and
confirmation rollback. The 23 existing skips require real study-plan PDFs.
GitHub's Python 3.14 CI and the live Supabase deployment are separate checks.

Official references: [Supabase PostgreSQL connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres),
[SQLAlchemy row locking](https://docs.sqlalchemy.org/en/20/core/selectable.html#sqlalchemy.sql.expression.Select.with_for_update).


PR2 follow-up: [validator parity report](validator-parity-report.md). S05 warnings
may accompany `valid: true` and do not prevent confirmation. Confirm still reloads
and validates saved data in the transaction; no new snapshot/valid flag is accepted.
At the persistence increment, the generator and UI remained separate migrations.
PR3 now adds database-backed generation and suggestions; see
[the generator contract](backend-proposal-generator.md). Frontend integration
is implemented in PR4; see [the API consumer and browser migration guide](frontend-planning-api.md).
