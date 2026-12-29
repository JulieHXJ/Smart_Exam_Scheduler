# PR4: frontend as a planning API consumer

## Baseline and PR dependency

This increment requires the **complete PR3** implementation. At inspection on
2026-12-28, GitHub main was `e5a157c`, and open PR #53 at `d853dcf` contained only
`frontend/test/generator-parity.test.mjs`. The previously delivered PR3 backend,
fixtures and documents had not been committed there. The companion
`smart-exam-pr53-missing-files.patch` restores those missing files without
reapplying the frontend test. This PR4 patch is an increment on that repaired
PR3 tree. It does not duplicate PR3's generator implementation.

If the full PR3 files already exist as local changes, commit them on the PR3
branch instead of applying the repair again. Check the PR's Files changed before
merging: it must include the scheduling generator, persistent generation routes,
backend tests and architecture/migration documents. After PR3 merges, create
`feat/frontend-planning-api` from updated main and apply this PR4 increment.

## Authoritative state and request lifecycle

React now loads reference data, import history, cycle inputs, proposals, versions
and confirmed schedules through the authenticated `/api/planning` APIs.
`workspace/store.ts` is an in-memory query cache with asynchronous actions.
It does not use Zustand persist or write production planning data to localStorage.
Language/theme/sidebar preferences can remain local.

- Initial loading waits for reference data and all cycle snapshots. A failed
  request renders an error/retry state, not an apparently empty usable workspace.
- Changes become visible as saved data only after server acknowledgement. Cycle,
  reference and proposal edits carry their server revisions. There is no automatic
  retry or overwrite after 409; an explicit reload is required.
- Writes are serialized in the client. Forms disable duplicate submissions;
  backend row locks and revision checks remain the actual concurrency protection.
- Editors retain their opening revision. A stale form is not silently rebound to
  a newer revision after refresh. Unsaved fields remain visible on failure; reopen
  the editor after reloading to review and edit the latest version.
- Session cleanup invalidates pending requests and clears the query cache.
  Late responses cannot repopulate another user's session. API requests retain
  `credentials: include`; structured API error codes are preserved.
- Use **Reload workspace** to see edits from another session/device. This PR does
  not add polling, WebSockets, background merge or offline editing.

The production component graph no longer imports the old scheduling engine.
`legacy-store.ts` and `scheduling.ts` remain only for transitional regression tests
until PR5 removes them. UI-only date enumeration, input feedback, import selection,
reference editing/undo and metadata presentation remain frontend responsibilities.
Shared-exam canonical identities for the live UI come from the backend resolver.

## Planning, editing and confirmation

**Generate schedule** calls the PR3 generation endpoint. The server immediately
saves a new draft and allocates its ID/version. The UI displays the returned
placement changes as a review of that saved draft; there is no unsaved local
proposal with a fake version and no second “apply” operation.

Manual edits use a debounced, read-only backend preview. The form only builds an
edited event/sitting snapshot; the backend reloads authoritative rooms,
constraints and registration data before checking it. Out-of-order preview
responses are ignored. Suggestions operate on the current form edits rather
than an outdated saved proposal. Saving calls PUT followed by backend validation.
If PUT succeeds but revalidation fails, the saved revision is retained and
confirmation remains disabled until revalidation/reload succeeds.

The confirm button requires the backend's `readyForConfirmation` for the displayed
edit revision. The server still performs its complete transactional revalidation,
revision and confirmed-baseline checks. The browser never creates a confirmed
status or timestamp. S05 warnings alone do not block confirmation; passed checks
and generic success/information lists are absent from the validation dropdown.
Conflict highlighting and pending reasons come from structured backend issues.
English/German labels are resolved in React from codes and parameters.

New read-only editor adapters (authenticated admins and testers):

| Endpoint | Body / response |
| --- | --- |
| `POST /api/planning/proposals/{id}/preview` | Revision guards + `draft: {events,sittings}`; returns `validation`, `pending`, `notices`, `readyForConfirmation` |
| Existing `POST .../{id}/suggestions` | Also accepts an optional unsaved `draft`; uses authoritative snapshot reconstruction |
| `POST /api/planning/proposals/{id}/batch-suggestions` | Revision guards, `draft`, `code`, optional `preferredDate`, `releaseManual`; returns `{proposalId,editRevision,suggestions}` |

Batch suggestions explicitly release manual placements in the search copy only;
date/slot/room locks remain enforced. The source proposal is never changed by a
suggestion or preview. Confirmed snapshots remain immutable.

## Reference Data and history behavior

- **Add exam** now lives in Reference Data and records programme/SPO and manual
  origin. Unmatched registration actions link there rather than creating hidden
  proposal-only events. Regenerate to include new reference records.
- Blank exam numbers remain blank. New unnumbered reference rows receive a
  separate `internalId` for editing/import undo; it is never used as an exam
  number or a registration match. Different unnumbered electives are preserved.
  Generator behavior and missing-number notices remain as defined in PR3.
- Applying an import, reference edit or undo persists the entire guarded reference
  document and audit history. Undo comparisons tolerate JSONB key ordering and
  DTO null/default fields, retaining actual manual edits.
- **Archive planning cycle** replaces the old browser-only permanent deletion.
  Archived cycles cannot be edited or regenerated, but their confirmed schedules
  remain readable. The server has no confirmed-proposal deletion API, so the
  previous local “delete confirmed schedule” action is removed from the live UI.
- The standalone demo build is now a **read-only sample-reference preview** and
  never reads/writes the production planning API. The separately deployed public
  Pages branch is not changed automatically by merging this branch. Interactive
  demo planning would require a separately authorized backend workspace.

## Explicit migration of an existing browser workspace

A stored `smart-exam-local-workspace-v1` is detected after an admin signs in.
Nothing is uploaded or deleted automatically. The UI offers a raw JSON backup
and an explicit confirmation dialog for copying to an **empty** server workspace.
Malformed backups still remain downloadable. Browser demo data uses another key
and is not imported into production.

`POST /api/planning/import-browser-workspace` is admin-only and atomic:

```json
{
  "expectedReferenceRevision": 0,
  "reference": {"exams": [], "rooms": [], "mappings": [], "history": []},
  "imports": [],
  "cycles": [{
    "term": "WS", "year": 2026,
    "inputs": {"constraints": {"periods": [{"start": "2027-01-21", "end": "2027-01-21"}], "weekdays": [4], "slots": [{"id": "first", "start": "09:00", "end": "10:00"}], "blocks": []}, "registrations": null},
    "drafts": [{"events": [], "sittings": []}]
  }]
}
```

The UI constructs the request from the old workspace's data fields, removing
browser IDs, versions, revisions, baseline and confirmation metadata. The server
locks reference state, checks the expected revision and refuses any existing
reference/import/cycle data. Duplicate cycles or an invalid draft roll back the
reference document and **all** imported cycles/drafts.

Historical placements can be copied as review drafts **rebuilt against the
current inputs of their respective cycle**, not as exact historic database
snapshots. Browser confirmation flags are never trusted or copied. Original
history is retained in the downloadable backup. All copied proposals must pass
backend validation and a new explicit confirmation. Unmatched-registration review
blockers are attached to copied drafts and cannot be bypassed through migration.

The dialog can omit historical drafts and copy only reference data and cycle
inputs; use that option when old proposal shapes/shared identities cannot be
imported safely, then generate new backend drafts. A nonempty server is never
merged or overwritten by this endpoint; use reviewed reference imports/edits for
that situation. Import limits are 50 cycles and 100 drafts per cycle.

## Deployment and verification

Render continues to host React + FastAPI, and Supabase remains managed PostgreSQL
only. No Supabase SDK, browser keys, Auth or direct database API is introduced.
The production UI now requires the existing planning database migration `0003`.
This increment adds no tables or Alembic revision. Optional generation provenance
adds an `origin` field in the existing JSONB snapshot for browser-import drafts.
No live Supabase data or Render environment was changed during patch preparation.

Before deploying, configure the existing server-only DATABASE_URL and run the
read-only readiness check from `backend/`:

```sh
python -m app.planning.check_database
```

A missing/misconfigured database displays an explicit unavailable state; there is
no fallback to browser-local planning. Run existing Alembic migrations if the
readiness check reports missing tables. The email OTP/session implementation is
unchanged; its sessions remain in memory and redeployment may require sign-in.

Use Node 24.15+ (or 22.22.2+) for the locked DOM test dependencies. From the repo
root, with the backend Python environment activated:

```sh
npm --prefix frontend ci
(cd backend && python -m pytest -q)
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run lint
```

A disposable PostgreSQL TEST_DATABASE_URL ending in `_test` enables integration
tests; never point it at production Supabase. Backend CI now installs Node/frontend
dependencies so its real-client integration test is an enforced gate, not a
permanent skip. Without Node/npm dependencies that individual bridge test skips
locally; without a test DB all PostgreSQL tests skip.

Coverage includes guarded writes, failed/partial requests, stale source revisions,
session response races, reference undo round trips, migration rollback, tester
permissions, actual DOM interactions, and the actual TypeScript client/store
against a local FastAPI + PostgreSQL server. DOM tests are not a claim of manual
cross-browser or live Render acceptance; perform the normal deployed smoke test
with a synthetic cycle before exposing shared faculty data.


Recorded verification for this increment (Python 3.12, PostgreSQL 16, Node 24):

- Backend with disposable PostgreSQL: **395 passed, 23 skipped** (optional real PDFs).
- Backend without TEST_DATABASE_URL: **330 passed, 88 skipped**.
- Frontend: **200 passed**, including 26 API-client/cache/ownership checks and
  seven DOM interaction scenarios alongside the existing parity/import suites.
- Production TypeScript/Vite build and ESLint pass. Existing Vite chunk-size and
  FastAPI TestClient deprecation warnings remain. The CI Python 3.14 result and
  deployed Render/manual browser acceptance are separate checks.
