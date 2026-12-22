# Nano Sofa — the new app

Photos, videos and batches of furniture photos made with AI models, for one
team. Python (FastAPI) + Postgres on the server, React + TypeScript in the
browser. The old app in `../app-v2` keeps running on its own; this one **uses
its picture engine** (`../app-v2/studio`, `../app/core`) without changing it.
How to put it on a server: [DEPLOY.md](DEPLOY.md). Every setting: [.env.example](.env.example).

## Commands (run them in `app-v3/`)

| | |
|---|---|
| `./dev` | the whole app on this computer, with fake AI → http://localhost:8010 |
| `./check` | style, types, tests, build, browser tests. **Run it before every commit** |
| `./check backend` / `frontend` / `browser` | one part |
| `cd frontend && npm run types` | after any change of an API answer or body |
| `cd frontend && npm run fix` | format the page code (Python: `ruff format . && ruff check --fix .`) |

First time: `python3.12 -m venv .venv && . .venv/bin/activate && pip install -r backend/requirements-dev.txt && (cd frontend && npm ci)`.
Tests need PostgreSQL 16 or Docker; `scripts/test-db.sh` starts it by itself.

`FAKE_AI=1` (default of `./dev` and of every test) draws pictures instead of
calling Google. Put `[[fail:RATE_LIMITED]]` or `[[fail-once:RATE_LIMITED]]` in any text field
or file name to see how the app handles that error.

## How a photo is made

1. A page uploads the source photo (`POST /api/uploads`) and orders work
   (`POST /api/jobs`): one **batch** with **items** (photos), each with **steps** (renders).
2. The web server writes the order and puts the steps in the queue **in the same
   database transaction** (`nano/jobs/queue.py`, the only file that knows DBOS).
3. The worker (`python -m nano.worker`) takes a step (`nano/jobs/runner.py`), calls the engine
   (`nano/engine/adapter.py`) with the catalogue version the batch was ordered with,
   stores the file and the cost, and moves the batch's `version` up.
4. The page asks `GET /api/batches/{id}?since=<version>` every 1.5 s (`useBatch`).

Rules that must stay true:

- The browser never talks to an AI provider and never holds a key.
- One failed photo never stops the others. Temporary errors are tried 3 times. A bad key,
  no credit or a full disk **pauses** the batch (`runner.py`), and a person resumes it.
- Nothing that may be paid for already is ordered again by itself: no film, and no photo whose
  answer got lost. A person can still do it.
- No order leaves the page while a chosen photo is still on its way to the server
  (`lib/uploading.ts`); it would be made with the photo that was there before.
- What a page shows before the server has it (the verdicts of Meli Tła) must reach the server
  before anything the server decides by it: a ZIP of the accepted, an order.
- Whoever changes a step locks its batch first and then reads the step again (`runner._locked`),
  so a click and the worker never overwrite each other.
- A killed worker costs at most the renders that were running. `tests/test_restart.py` kills it for real.
- A batch of many photos keeps the catalogue version, model and settings it was ordered with.
  One-photo pages use the newest catalogue; each render notes its version (`Step.catalogue_version_id`).
- Deleting photos does not change what was spent (`past_costs`).
- A sample, preset or setting that names an upload keeps it from the nightly clean-up (`housekeeping.used_uploads`).
- Pictures live as files in `DATA_DIR/outputs`; the database holds names and facts.
- The picture rules of `../ARCHITECTURE.md` (prompts, references) live in the engine. Don't copy them here.

## Where things are

```
backend/nano/
  settings.py db.py models.py    settings from the environment, database, tables
  storage.py catalogue.py batches.py security.py    photos, catalogue versions, orders, accounts
  start.py worker.py web.py      what the Docker image runs (APP_ROLE=web or worker)
  cleanup.py backup.py           nightly: old files go, new photos are copied to a storage
  import_old/                    brings the photos and catalogue of the old site
  engine/    the old picture engine behind one door; fake.py = fake AI
  jobs/      queue, one step, nightly work (chores.py lists it)
  kinds/     how one kind of batch plans its steps (Meli Tła: mask → background → fill;
             colour_set.py: the first colour, then the others with it as their scene)
  api/       one file per topic; every file with `router` is found by itself;
             limits.py: how big a request may be, how many use the database at once
  migrations/ database changes (`alembic`), run by `python -m nano.migrate` at start
frontend/src/
  app/       shell: menu, login, list of pages (pages.ts)
  api/       typed client, hooks (hooks.ts), types made from the Python code (schema.d.ts)
  ui/        shared pieces: Workspace, Section, Choice, PhotoPicker, FolderDrop, Lightbox, Dialog, Toast
  lib/       small helpers without screens
  studio-form/   the form and preview that Zdjęcia and Lab share
  pages/<name>/index.tsx    one folder per page, loaded when opened
tests/       server tests on a real Postgres; frontend/e2e = browser tests on the real app
```

## Adding things

- **An address of the API**: a new file in `backend/nano/api/` with `router = APIRouter()`, answers as pydantic
  models, `Db`, `CurrentUser` or `AdminUser` from `deps.py`, errors with `problem(status, "Polish text", "CODE")`.
  Then `npm run types`. Routes need a login unless they are on `public_router`.
- **A page**: a folder in `frontend/src/pages` + one line in `app/pages.ts` + a browser test.
- **Page styles**: a css file in the page folder, every rule under one class of that page
  (`.catalogue …`): styles stay loaded after leaving the page.
- **A database change**: edit `models.py`, then `scripts/new-migration.sh "what changed"`; read the file it wrote.
- **A model or its price**: `../app-v2/models.json`. A fabric, colour, backdrop or scene: the Katalog page, no code.

Texts on the screen are Polish, prompts and code English. Files stay under 400 lines
(`./check` enforces it). Comments say why, not what.
