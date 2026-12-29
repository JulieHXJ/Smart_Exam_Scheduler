# Smart Exam Scheduler

Smart Exam Scheduler is a prototype for preparing and reviewing faculty exam schedules. Use **Reference Data** to import exam definitions, rooms, mappings and historical schedules. Create a **Planning Cycle** to import term-specific registration counts, review constraints and generate a proposal. View confirmed versions in **Schedule**.

## Run locally

Install Python, Node.js 24.15+ and Docker with Compose. From the repository root, create the Python environment and install dependencies.

```bash
python3 -m venv .venv
make install
cp backend/.env.example backend/.env
```

Set your local allowlisted email and a random `AUTH_SECRET` in `backend/.env`. Use the example SMTP settings for Mailpit. Then run:

```bash
make db-up
make migrate
make dev
```

Open [the app](http://localhost:5173), request a login code and read the message in [Mailpit](http://localhost:8025). The [FastAPI docs](http://127.0.0.1:8000/docs) are available separately. Run `make test` for backend tests and `npm --prefix frontend run build` to check the frontend build.

## Review an import

1. Upload the file from **Reference Data**, or from **Planning → Import Registrations** for the matching term.
2. For THA study plan PDFs and school mapping workbooks, review the report before choosing **Apply import**. Compare source rows and review reasons against the original file.
3. Open **Reference Data → Import history** to revisit a saved report or undo the latest eligible reference import. In Planning, **Undo registration import** restores the previous counts for that cycle.

The [developer documentation](DEV_DOC.md) covers supported formats, audit checks and the storage model. The [public demo](https://juliehxj.github.io/Smart_Exam_Scheduler/) is deployed separately from `demo/github-pages` and runs with sample data. Use the local app for imports that need the school-file parsers.


### Persistent planning backend

PostgreSQL-backed planning APIs are available under `/api/planning` after Alembic
migration `0003`. See [Supabase/Render setup and API contract](docs/persistent-planning-store.md).
The React workspace reads and saves through these APIs; PostgreSQL is required.
See [the frontend migration and browser backup guide](docs/frontend-planning-api.md).
Production planning data is no longer saved in localStorage. Legacy in-memory demo APIs require `ENABLE_DEMO_API=true` (local only).


### Validator parity

Backend scheduling rules and shared-exam resolution live under
`backend/app/scheduling/rules/`. See the [PR2 parity report](docs/validator-parity-report.md).
`npm test` temporarily runs both TypeScript and Python validators against shared
fixtures: activate the backend Python environment first, or set `PYTHON` to its
executable. Backend unit tests run without Node; the real frontend-client integration
test also needs Node and `npm ci` (CI installs both). The retired frontend engine
and local store remain only for regression tests until PR5.
