# ADR 0008: Backend scheduling engine and persistent planning state

- Date: 2026-12-18
- Status: Accepted target architecture; migration in progress
- Baseline: `548e4e76cf28f067a56d458ffe51449c4e62c95e` (`main`, merged PR #49)

## Context

`frontend/src/features/workspace/scheduling.ts` currently owns validation,
proposal generation, room selection/batching and conflict explanations. Browser
Zustand/localStorage is the working planning state. The existing backend uses a
smaller, different `ScheduleAssignment` contract and demo in-memory stores.
Existing SQLAlchemy models and Alembic migrations do not mean the deployed
planning workflow is using PostgreSQL.

## Decision

FastAPI will own the scheduling engine and authoritative planning state. React
will edit inputs, call the API and display proposals/conflicts. Business rules
and their unit tests belong in `backend/app/scheduling/` and `backend/test/`.
UI state, translations, import selection/undo presentation and basic form checks
may stay in React. Do not copy the whole TypeScript engine into a Python monolith;
extract rules and generation services incrementally as migration proceeds.

The first increment introduces an independent snapshot domain contract and pure
validator. It does not extend or replace `app/validator/schedule.py`, connect the
frontend, change the generator/confirmation workflow, or introduce persistence.
The old API stays compatible. Two implementations temporarily coexist until
parity and frontend migration permit deletion; the backend is the **target** sole
rule engine, not yet the authority for the existing UI in PR1.

### Contract and validation

- `POST /api/scheduling/validate` receives the proposal snapshot itself (no
  `proposal` wrapper), using current frontend camelCase names.
- Authenticated admins and testers may validate. This read-only computation
  neither loads a proposal by ID nor trusts a browser-provided validity flag.
- Respond with `{valid, issues}`. Domain violations return HTTP 200; malformed
  input returns 422; unauthenticated access returns 401.
- Issues contain stable `code`, machine-readable `reason`, `severity`,
  `sittingKeys` and structured `params`. No translated English `message`.
  The UI will translate `(code, reason)` and interpolate parameters.
- Unrelated proposal/UI metadata is ignored. Required domain fields and their
  types are validated. Duplicate identities and invalid configuration are 422;
  unknown references are issues. Dates use ISO dates; times use `HH:mm`;
  weekdays retain JavaScript numbering (Sunday=0).
- A complete proposal is validated, including missing active sittings. An empty
  placement list for an active event must not be reported as a valid schedule.
- Pair conflicts are returned once with both affected sitting keys. Student
  conflict edges are undirected. Aggregate attendance never invents student
  conflict edges or guarantees clash freedom.

### Database and deployment

**Browser → Render FastAPI → Supabase PostgreSQL**

- Render continues hosting FastAPI and React.
- Supabase is only managed PostgreSQL, accessed through SQLAlchemy/psycopg and
  Alembic using a server-side `DATABASE_URL` with SSL.
- FastAPI remains the sole business API, authentication boundary and rule engine.
  Do not introduce Supabase Auth, browser database/REST access, or Realtime here.
- The deployment discussed does not yet persist planning data. This ADR records
  a decision, not a claim that Supabase is provisioned or connected.
- Add a separate `feat/persistent-planning-store` PR after validator parity
  foundation and before frontend authority switches to backend. Persist cycles,
  reference exams/mappings, rooms/availability blocks, registrations,
  proposals/sittings, versions and revisions through repository/service layers.
  Preserve existing reference data migrations; retain demo seeds only for dev.
- Future confirm must reload authoritative data, check revision and revalidate
  inside the persistence transaction. Browser `valid` is never sufficient.
  Database constraints protect simple invariants; scheduling rules belong to the
  engine. Concurrent/stale changes must reject confirmation, not overwrite data.

Provider free-plan quotas/lifecycles are not contractual architecture assumptions;
verify them when provisioning. No Supabase credentials belong in the frontend or
in this repository.

## Migration acceptance

Track the five engine PRs, the additional persistence prerequisite, rule coverage
and Department Admin requirements in
[the migration checklist](../scheduling-engine-migration.md). Delete the old
frontend engine only after backend business scenarios, parity, API integration
and frontend import removal pass. The permanent rule implementation will be
backend-only; parity foundation does not complete that migration.


## Persistence implementation follow-up

After PR #50, the additional persistent planning store introduces relational
cycle/proposal/version/sitting identities with typed JSONB reference/input/domain
snapshots. This preserves current frontend metadata without forcing it into the
older demo/reference ORM model. See [storage and rollout details](../persistent-planning-store.md).
Legacy demo routes become explicit opt-in; production uses `/api/planning`.
This implements backend persistence and transactional confirmation guards, while
canonical event generation and frontend integration remain separate stages.


## PR2 validator completion

The orchestration now delegates to pure availability, capacity, cohort,
registration, locks, references, shared-exam and advisory modules. Shared
reference identities/counts/conflicts are resolved by the backend and used in
persistent snapshots. S05 is an actionable warning and does not invalidate a
proposal; empty/passed/generic information rows remain omitted. A transitional
real-TypeScript/real-Python parity gate covers 97 scenarios with explicit
whole-proposal/normalization differences. See the
[parity report](../validator-parity-report.md). Frontend caller migration and
engine deletion remain PR4/PR5; event preparation/generation is PR3.


## PR3 backend generation

The deterministic generator now prepares events from authoritative Reference
Data and cycle registrations, reuses the validator rule modules for candidate
checks, and persists a new draft through the existing transaction/version service.
Manual and locked assignments remain protected; removed locked source identities
must be resolved explicitly. Registration-only decisions do not create exams
outside Reference Data. Generation provenance and review blockers use the existing
JSONB snapshot, with no new tables or direct browser database access. Confirmation
reruns validation and rejects stale revisions, changed baselines and unresolved
input errors. See [the generation contract](../backend-proposal-generator.md).
Frontend cutover remains PR4; deletion of transitional implementations remains PR5.


## PR4 caller migration

Production React now consumes persistent reference/cycle/proposal APIs and renders
backend validation/generation results. Its query cache is memory-only; explicit
revision checks and server acknowledgement protect writes. Old browser workspaces
can be backed up and explicitly copied into an empty server; browser confirmation
flags become review drafts, never trusted confirmations. Extra read-only editor
preview/batch adapters reuse the same backend snapshot reconstruction and rules.
See [the frontend API guide](../frontend-planning-api.md). Retired frontend engine
and local-store modules remain solely in the transitional test harness for PR5.
