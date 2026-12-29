# Smart Exam Scheduler — Developer Documentation

**Status:** React consumes the persistent FastAPI planning APIs for reference/cycle inputs, generation, validation and confirmation. PostgreSQL is required. FastAPI also provides email OTP and school-file previews.
**Updated:** Nov 2026

## 1. Architectural goal

Smart Exam Scheduler is a **change-aware, iterative examination planning application**. A Planning Cycle retains its identity while data and constraints evolve. Administrators can validate an existing schedule, generate a candidate revision, inspect its differences, and confirm a new version without overwriting historical versions.

### Unified workflow

```text
Open / Create Planning Cycle
            |
Load reusable reference data and current examinations
            |
    Update data (optional) 
            |                                    
   Detect changes / review impact                
            |                                   
  Review or edit constraint configuration <------+ 
            |                                    |
    Validate current schedule                    |
            |                                    |
      Generate proposal                          |
            |                                    |
       Review and compare -----------------------+
            |
     Confirm & save version
            |
       Export (optional)
```

Registration data is provided in second stage; absence of registration data must not block an initial schedule. 

## 2. Repository organization

The current backend is organized around FastAPI routers, Pydantic models, mock data, and validation functions. The following tree is the **target organization for the ongoing prototype**; files that are not yet on remote `main` must be created or committed from the local feature branch.

```text
backend/
  app/
    main.py
    api/
      router.py
      auth.py
      planning_cycle.py
      rooms.py
      proposals.py
    auth/core.py
    data/mock_data.py
    data/demo_plan.py
    validator/schedule.py
    generator/proposal.py
    generator/schedule_diff.py
    models/...
  test/
    test_auth_api.py
    test_proposal_api.py
    test_room_api.py
    test_schedule_validation.py
  .env.example
  requirements.txt
frontend/
  src/features/auth/components/LoginForm.tsx
  src/pages/LoginPage.tsx
  src/app/router.tsx
  vite.config.ts
mailpit.compose.yml
DEV_DOC.md
```



## 3. Domain model and ownership

| Concept | Purpose | Lifetime |
| --- | --- | --- |
| StudyPlan | Curriculum and program-specific examination references | Cross-cycle reference data |
| ExamDefinition | Reusable examination identity and basic properties | Cross-cycle reference data |
| PlanningCycle | One semester's exam-planning period | One planning period |
| ExamEvent | An examination demand for a specific cycle | One Planning Cycle |
| Registration | A student's registration for an examination occurrence | Specific cycle/occurrence |
| ExamSitting | A concrete sitting or batch of an ExamEvent | Subject to final scheduling design |
| Schedule | One planned or confirmed version | Versioned per cycle |


## 4. Validation architecture

Current schedule validation implementation:

```text
validate_schedule(...)
  ├── check_exam_exists(...)
  ├── check_exam_period(...)
  ├── check_room_exists(...)
  ├── check_room_capacity(...)
  ├── check_room_availability(...)
  └── check_room_overlap(...)
```


**Implemented/tested categories:**

- Examination outside the allowed planning period.
- Insufficient combined room capacity.
- Room unavailable during an examination.
- Overlapping examination assignments using the same room.


## 6. API design

### Authentication endpoints

| Method | Endpoint | Behavior |
| --- | --- | --- |
| POST | `/api/auth/request-code` | JSON `{ "email": "..." }`; generic response regardless of whether allowlisted |
| POST | `/api/auth/verify-code` | JSON `{ "email": "...", "code": "..." }`; validates and sets session cookie |
| GET | `/api/auth/me` | Current authenticated email and role |
| POST | `/api/auth/logout` | Invalidate and clear session cookie |


### Planning endpoints

| Method | Endpoint | Behavior |
| --- | --- | --- |
| GET | `/api/exams` | Mock examinations |
| GET | `/api/rooms` | Mock rooms |
| GET | `/api/students` | Mock students |
| GET | `/api/registrations` | Mock registrations |
| GET | `/api/planning-cycles` | List cycles |
| GET | `/api/planning-cycles/{cycle_id}` | Read cycle |
| GET | `/api/planning-cycles/{cycle_id}/schedules/current` | Current confirmed schedule |
| PUT | `/api/rooms/{room_id}/unavailability` | Add/update blocked interval |
| POST | `/api/planning-cycles/{cycle_id}/validate` | Validate current schedule |
| POST | `/api/planning-cycles/{cycle_id}/proposals` | Generate proposal |
| GET | `/api/proposals/{proposal_id}` | Proposal and diff |
| POST | `/api/proposals/{proposal_id}/confirm` | Confirm new version |



## 7. Local development

Follow the [local setup for your platform](README.md#local-setup). Start the full development stack with `make dev` on macOS or Linux, or `.\dev.ps1` from Windows PowerShell.

For local email testing, configure the allowed sign-in email, `AUTH_SECRET`, and the Mailpit SMTP settings in `backend/.env`. The example sets SMTP port `1025`. Restart FastAPI after changing the file.

- [Mailpit UI](http://localhost:8025)
- [Swagger](http://localhost:8000/docs)

End-to-end local check: request OTP → read in Mailpit → verify OTP → /api/auth/me returns the role → logout → /api/auth/me returns 401. Placeholder email addresses are valid only when Mailpit intercepts local messages.

### Database setup and migrations

From the repository root, start PostgreSQL and check that it is ready:

```text
docker compose -f postgres.compose.yml up -d
docker compose -f postgres.compose.yml exec db pg_isready -U smart_exam -d smart_exam
```

The example `DATABASE_URL` in `backend/.env.example` matches the local Compose service. Confirm that `backend/.env` has the corresponding value, then apply migrations:

- macOS or Linux: `make migrate`
- Windows PowerShell: `.\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head`

### Study plan import

See [StudyPlan, ExamDefinition and BZV import](docs/study-plan-import.md) for file validation, PDF preview, database import, version checks and acceptance steps. Apply Alembic migration 0002 before database preview or import.

## 8. Planning workspace and data imports

The React workspace in `frontend/src/features/workspace/` uses an in-memory API
cache over the PostgreSQL planning store. Applying an import saves its selected
rows and audit through a guarded server write. Failed/stale writes never become
saved browser state. The old localStorage workspace remains available for backup
and explicit copying into an empty server store. See [the PR4 workflow and
migration guide](docs/frontend-planning-api.md).

| Data | Supported workflow | Acceptance check |
| --- | --- | --- |
| Study plans | Supported THA PDF layouts in the local app, or the prepared spreadsheet template | Match the programme and SPO to the PDF. Check that all source exam rows are represented, then verify the classification and reasons for review or exclusion. |
| Exam mappings | School Excel workbooks in the local app, or the prepared template | Check both exam numbers and, when available, each programme and SPO. Review unmatched pairs against the corresponding study plans and confirm that the exams are actually held together. |
| Rooms | THA room workbook or prepared spreadsheet | Verify room codes and capacities. The Room column includes the code in parentheses when a distinct name is available. |
| Historical schedules | Supported faculty workbook layout or prepared spreadsheet | Verify the term, dates, rooms and exam numbers against the original. |
| Registrations | School Excel export in the local app, or the prepared counts template | Open the matching term and compare incoming counts to the previous counts and exam catalogue before applying. |

The study plan report lists imported candidates, rows requiring review, excluded rows and BZV prerequisites. Each entry includes the original page, exam number where present and the classification details. Use the counts to reconcile parsed rows, and compare against the PDF to catch an unrecognized row or page. Portfolio components and placeholder exam numbers can require confirmation from the exam office before scheduling.

Mapping reports show resolved pairs, rows requiring review and excluded rows with their reasons. Reconcile the workbook against the report, then use the current study plans, registrations and historical schedules to identify potential shared exams beyond the workbook. Course equivalence alone does not establish that exams share a sitting.

Reports from supported imports are saved under **Reference Data → Import history** when applied. The latest reference import can be undone until a later reference edit or import. Registration undo is independent per cycle and restores the previous counts. Applying or undoing data updates can make a proposal stale. Review the updated inputs and regenerate the proposal when needed.

## 9. Next milestones

1. Validate school data with the exam office, especially portfolio components, placeholder exam numbers and shared-exam mappings.
2. Complete PR5 cleanup of the retired frontend engine and transitional parity harness.
3. Extend scheduling constraints and benchmark proposal generation against representative planning cycles.
4. Harden deployment and access controls for shared use.

## Short Render pilot

Use one **Free Web Service** with the **Docker** runtime and the repository's root Dockerfile. Pick the branch with the pilot changes and use `/health` as the health check. The same service hosts the frontend and API.

Set these server environment variables in Render:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Server-only SSL-enabled Supabase PostgreSQL connection string |
| `EMAIL_TRANSPORT` | `brevo` |
| `BREVO_API_KEY` | API key created in Brevo |
| `BREVO_SENDER_EMAIL` | Sender address registered and verified in Brevo |
| `AUTH_SECRET` | Generated random secret with at least 32 characters |
| `AUTH_SECURE_COOKIE` | `true` |
| `ALLOWED_ADMIN_EMAILS` | Comma-separated addresses for pilot users who need to import data |
| `ALLOWED_TEST_EMAILS` | Comma-separated addresses for the other pilot users |

Planning data is shared through PostgreSQL. Apply the existing Alembic migrations and run `python -m app.planning.check_database` before switching the frontend. A missing database produces a retry/error state. The service still keeps login challenges and sessions in memory, so a service restart can require a new login.

After deployment, check `/health`, then ask a consenting tester with a school mailbox to sign in and confirm the code arrived. Test one small simulated import and generate a draft before distributing the URL. Use synthetic data for this pilot.
