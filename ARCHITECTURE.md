# Architecture — Nano Sofa Studio

Concept + flow + invariants. Read this before touching prompt wording,
material data, or the deploy pipeline. The README covers install/run;
this file covers *why the code is shaped the way it is*.

## What this is

An internal studio for generating **product photos and videos of furniture**
(sofas and beds) with Google Gemini image models ("Nano Banana") and Veo 3.1.
The user picks a base product photo plus parametric variant choices —
color (TreeTale fabric matrix), material, size, legs, scene, camera — and the
app assembles a tightly controlled prompt with reference images, calls Gemini,
and stores the renders. Non-technical teammates run it as a Docker container
that updates itself.

## System shape

```
Browser (React UI, static)          FastAPI (app-v2/server.py)         Shared core (app/core/)
┌─────────────────────────┐  POST   ┌─────────────────────────┐        ┌──────────────────────────┐
│ /       configurator    │ ──────▶ │ /api/generate            │ ─────▶ │ generator.py             │──▶ google-genai
│ /video  video studio    │  form   │ /api/generate-set        │  Gen-  │  prompt assembly, retry, │    (Gemini / Veo)
│ /editorial freeform     │         │ /api/generate-variants   │  Request│  alpha-flatten, history │
│ /help   user guide      │         │ /api/generate-free       │        │ video_generator.py       │
└─────────────────────────┘         │ /api/generate-video      │        │ cost_tracker.py (SQLite) │
        ▲                           │ /api/config, /healthz …  │        │                          │
        │ static files + JSON       └─────────────────────────┘        │ schema_loader.py         │
        └───────────────────────────────────┘                           │ leg_browser.py           │
                                                                        └──────────────────────────┘
Outputs: PNG/JPG → outputs/  (volume-mounted in Docker; EXIF-stamped "Nano Sofa Studio v2")
```

- **API keys are per-user, browser-side.** Stored in `localStorage`, sent with
  each request. The server never holds a `GEMINI_API_KEY`.
- **Site login is one middleware.** `SITE_PASSWORD` (empty = off, the default
  for local installs) closes every route except `/healthz` and `/login`
  (`studio/site_login.py`). The session is a signed cookie; the server stores
  nothing. `ADMIN_TOKEN` is separate and still guards the catalogue.
- The split is deliberate: `server.py` owns HTTP + translating UI ids into
  English prompt fragments; `app/core/generator.py` owns the model call
  (prompt text assembly, reference-image collection, retries, error taxonomy).

## Flow of one generation

1. UI posts form fields (`kind`, `color`, `mat`, `size`, `legs`, `cam`, `lens`,
   `tod`, `shadow`, `env`, `model`, `aspect`, `res`, `seed`) + `base_image`.
2. `server.py` maps Polish/UI ids → English prompt fragments
   (`_MATERIAL_PL_TO_EN`, `_MATERIAL_TEXTURE_EN`, scene/camera tables) and
   builds a `GenerationRequest` that DECLARES every available reference:
   base product, leg reference (from `legs/manifest.json`), scene reference,
   the curated material views (macro, left/right, behaviour, application),
   the exact colour (`upholstery_hex` → a flat colour-patch reference) and
   free-form extra refs. It also tags the request with catalog ids
   (`color_id`, `material_id`, `fabric_code`) that travel into PNG tEXt,
   the trace and the cost DB.
3. `generator.plan_reference_slots()` is the ONE place that applies the
   model's `max_refs` cap and fixes the slot order; the prompt text and the
   trace number slots from the attached list, never from the declared
   fields, so a dropped reference can never mislabel the ones after it.
   The prompt text itself comes from `app/core/prompt/`: the request is
   turned into a `PromptSpec` (`product_spec`), and `compile_prompt` emits
   the paragraphs in the order fixed in `compile.py`, with the wording in
   `sections.py`. Editorial fills the same spec via `freeform_spec`. Any
   change to wording or order shows up in `tests/golden/` (see
   `docs/EVAL.md`). `generator.generate()` then flattens alpha,
   calls Gemini with exponential backoff, classifies failures, saves the
   image, logs cost to SQLite (`app/state/costs.db`).
4. Debugging wording: `NANO_SOFA_LOG_PROMPT=1` dumps the full prompt that
   crossed the wire. Off by default.

**Editorial mode** (`/editorial` → `/api/generate-free`) is the exception to
the flow above: pure text-to-image, no base product slot. The user's brief
leads; optional picker fragments (style from `_EDITORIAL_STYLES`, scene,
light, lens, camera height, TreeTale palette, fabric cue) are appended as
art direction (fabric + palette are hard constraints, people-in-frame picker
defaults to an explicit no-people negative), plus up to 3 moodboard refs.
`GenerationRequest.freeform_prompt` carries the composed text verbatim — the
variant prompt assembly, preserve list, and base-image validation are all
skipped. A picked fabric declares its whole curated reference set (macro,
left/right, behaviour, application) and a picked colour its exact colour
patch — `generator.plan_freeform_reference_slots` applies the engine's cap
and `mappings._build_freeform_prompt` describes only the attached slots.

Editorial is also where the two non-Gemini engines live, both fed the very
same composed prompt and reference plan and both ending in the shared
persist / cost-row / trace tail (`studio/external_engine.py`), so History
and Experiments treat every engine alike:

- `studio/openrouter.py` — OpenRouter Images API with the user's own
  OpenRouter key (browser-stored, like the Gemini key): FLUX.2 pro,
  Seedream, Krea and, since 2026-09, OpenAI GPT Image 2 / 1 / 1-mini
  (16 `input_references`, `quality` tier). Banned from the variant pipeline
  per the bake-off.
- `studio/openai_images.py` — GPT Image 2.5 Flare / Sunburst called directly
  at api.openai.com with the user's OpenAI key. Two entry points share the
  HTTP call (`generate_openai`): the editorial dropdown (freeform prompt +
  freeform plan) and `generate_product_openai`, which runs the **product
  pipeline** — base photo, leg / scene / fabric set / colour patch /
  moodboards, the full variant prompt numbered from the attached images —
  and returns a Gemini-shaped `GenerationResult`. The experimental **Lab**
  tab (`/lab`) is the studio wizard bundle in `data-mode="lab"`: same
  sections, OpenAI key in the topbar, beds by default, and every product
  route (`/api/generate`, `-set`, `-variants`, `regenerate-variant`)
  dispatches through `routes_generate._render_product` to that engine when
  the model is an OpenAI one. With references the call is
  `/v1/images/edits` (`image[]` × ≤16, `input_fidelity: high`), otherwise
  `/v1/images/generations`; sizes are explicit WIDTHxHEIGHT multiples of 16
  per aspect (`size_for_aspect`), `quality` up to `xhigh` / `max`, cost
  computed from the returned token usage at the published rates.

## Sources of truth

| What | Where | Notes |
|---|---|---|
| Model registry: ids, engine, caps, resolutions, aspects, prices, deprecation, ETA seeds, defaults per surface | `app-v2/models.json` via `app/core/model_registry.py` | Since 2026-10-20 the ONLY place a model id or price may appear (`tests/test_model_registry.py` greps the tree). Server, cost tracker, engines and the UI (`/api/config`) all read it. |
| Prompt contract (preserve lists, system instruction, output vocab) | `prompts/schemas/sofa.json` | No longer carries models. Takes effect on server restart. |
| Leg reference library | `legs/manifest.json` + renders | See `legs/ADDING-A-LEG.md`. |
| Materials, colours, **backdrops and scenes** | `app-v2/catalog.json` | Since 2026-10-20 (phase 3) a backdrop entry carries everything about one studio look: hex, the prompt paragraph, the curated plate, the look locks (= catalog treatment) and the normalize tones. Server (`studio/catalog.py`, `mappings`, `normalize`), browser (`/catalog.js`) and tests read the same entry. |
| Model research notes | `docs/research/nano-banana-state.md`, `docs/research/gpt-image-state.md` | Refreshed by the `nano-banana-researcher` / `gpt-image-researcher` agents. |
| Evaluation harness | `scripts/eval_cases.py`, `tests/golden/`, `scripts/eval_matrix.py`, `scripts/eval_report.py` | See `docs/EVAL.md`. Any prompt change must update the goldens in the same PR. |

## Invariants (hard-won — do not relearn these)

1. **The English material noun outweighs the texture spec.** A bare noun like
   "chenille fabric" pulls the model toward its stereotype (velvet) and
   silently cancels a paragraph of texture description. The noun must agree
   with the spec ("woven textured chenille fabric"). Learned twice:
   plecionka (a794761), szenila (ab1f898).
2. **Materials & colours live in `app-v2/catalog.json`** — the single source
   of truth. `server.py` derives its prompt dicts from it; the browser gets it
   as `window.NS_CATALOG` via `GET /catalog.js` (no-store); the schema enum is
   validated against it at startup. The only thing still hand-synced is the
   `.mat-*` picker *visual* in `styles-v2.css` (keyed by the catalog's `tex`
   field) — keep the visual in agreement with `texture_en` (e.g. no glossy
   sheen sweep on matte fabrics).
3. **Video: never send `person_generation` unless explicitly set** — sending
   it blind caused `INVALID_REQUEST` (9cb5931). Empty string = let the API
   apply its per-mode default.
4. **Fotosesja/variants: no fabric-swatch reference image** — including it
   collapsed the framing (b59b49b).
5. **Cache busting is automatic**: Vite emits hashed asset filenames, so
   Watchtower-updated clients can never run stale JS against a new API.
   The one non-hashed asset is `/catalog.js`, which is served with
   `Cache-Control: no-store` for the same reason.
6. **`/docs` belongs to Swagger**; the user guide lives at `/help`.
7. **Beds vs sofas share one pipeline**: `product_type` switches prompt
   blocks; platform/divan beds set `leg_count=0`.
8. **The CAMERA paragraph owns the viewpoint** (2026-10-20, phase 2b). The
   system instruction protects product identity only; it must never say
   "preserve camera angle" — with that sentence the model ignored every
   requested yaw (measured: `docs/eval/baseline-nb2-or.md`). Camera comes
   in the first ~6 % of the prompt, before the backdrop and the material
   paragraphs; nothing after it re-describes a viewpoint.
9. **Every attached image is described, with a scope.** Each reference
   paragraph names what to take and ends with what not to take ("take
   nothing else"). A detail / macro shot never gets images that show a
   whole product at hero distance (the cyclorama plate, the in-use photo):
   `plan_reference_slots` drops them, so a macro cannot be pulled back to a
   hero by its own references (measured: mask 0.31 → 0.74).
10. **Wording changes are measured, not argued.** Change `app/core/prompt/`,
    update `tests/golden/`, run `scripts/eval_matrix.py` on the same model
    as the last baseline, link the compare in the PR (`docs/EVAL.md`).
11. **Exactly three background inputs** (phase 3): a backdrop id, a scene id,
    or `custom` with the user's photo — one form field, `background`, one
    picker (section 01). `catalog`, `catalog_profile` and `env` are accepted
    as aliases for old presets and map onto it. A scene upload is accepted
    only for `custom` or with `scene_from_render=1` (a previous render reused
    as the room, which the prompt then names truthfully). A locked backdrop
    replaces any caller scene with its own plate and strips moodboards. The
    old "tryb" select, tweaks panel, anchor picker and alpha checkbox are gone
    because none of them reached the prompt (`tests/test_background.py`).
12. **A locked backdrop locks the light, not the camera** (phase 4). Its
    `locks` block is `tod` + `shadow`; `camera_defaults` fill only fields a
    client left empty. Shot type, lens, depth of field, height, yaw and the
    detail region are the caller's under every background. The numeric
    CATALOG FRAMING CONTRACT exists for `hero` only; `close_up`,
    `detail_fabric` and `detail_corner` are `TIGHT_SHOTS`: no plate, no
    in-use photo, their own CAMERA / SCENE paragraphs, no normalization.
    Without the plate a close-up's SCENE must still name the backdrop's
    tone and hex and discard image 1's background (2026-10-21: "warm soft
    ivory" alone rendered the close-up of a frame set beige).
    In a colour set (`/api/generate-set`) on a locked backdrop the variants
    never see the anchor, so after normalization each hero variant is
    registered onto the anchor (`normalize.match_anchor_geometry`: edge-map
    correlation, one scale + shift) — the prompt contract alone let a real
    set's bed width wander 0.90–0.94. Registration, not a product matte:
    cream on ivory defeats every matte threshold. A weak match (< 0.75),
    a scale beyond ±16 % or a resized canvas leaves the variant untouched
    (`tests/test_geometry_lock.py`).
    Every render of a set also takes one reference's studio light field
    (`normalize.match_background_tone`): the anchor in Warianty (any studio
    backdrop, hero framings), the uploaded source in Seria and its per-tile
    regenerate — a recolour repainted the wall with the upholstery (cream on
    beige, silver on grey). Only confident empty-backdrop pixels move fully;
    the product moves ≤ ±3. A border that does not follow a smooth field
    (a room: residual 39–65 vs 1–3 on a sweep) leaves the render untouched
    (`tests/test_backdrop_tone.py`).
13. **The JSON preview is the request** (phase 5). `wizard/request.js`
    builds the multipart entries once; the JSON tab, the footer's reference
    budget and the three POSTs (Generuj, Warianty, Seria) all read those
    entries. `referenceBudget` mirrors `plan_reference_slots` so the UI can
    say which images will be attached — the server stays the authority;
    when the planner's rules change, change the mirror in the same PR.

## Deploy loop

```
edit → commit → push (main) → GitHub Actions (docker.yml):
     tests (prompt invariants + API smoke) → multi-arch image → GHCR
     → Watchtower on user machines pulls it

```

**Local edits are invisible to users until pushed** — there is no other
deploy path. Local dev: `./app-v2/run.sh` (uses `.venv`, port 7861).

## Refactor roadmap (2026-08)

- [x] Remove dead Gradio app + `/v1` static UI (5b2f4c7)
- [x] Single source of truth for materials/colors (`app-v2/catalog.json` + `/catalog.js`)
- [x] Vite build: production React, ES modules, self-hosted fonts, hashed assets
- [x] Split `server.py` into `studio/` modules (paths, catalog, mappings, request_builder, media, routes_*)
- [x] Split the frontend `App()` into components — started 2026-10-21 (phase 5): `src/wizard/` holds Tło, Kamera, Referencje, Pościel and the Section wrappers; `wizard/request.js` is the one request builder (FormData, JSON preview and the reference budget come from the same entries). Colour / material / size / legs / base photo and the stage panes are still inline in `app-v2.jsx` (~2200 lines)
- [x] Prompt-invariant tests (texture spec must survive into the final prompt) + smoke tests gating CI
- [x] WebGL 3D preview branch — **archived, not merged** (2026-10-21). `worktree-webgl-3d-preview` holds two commits (a WebGL bed preview, a VPS brief) on top of the pre-split monolith, 40+ commits behind; nothing it touches exists in that shape any more. The local worktree checkout is removed; the branch stays on origin as a reference. A 3D preview, if wanted, is re-implemented against `src/wizard/` components.
- [x] Predictability refactor, phases 0–6 (2026-10-20/21): see `docs/REFACTOR-PLAN-2026-10.md` for the diagnosis, each phase's gate and what is still unmeasured.

## How to change the prompt

The prompt is compiled, not written by hand per call. To change what the
model reads:

1. **Wording** → `app/core/prompt/sections.py`, one function per paragraph.
   **Order** → `app/core/prompt/compile.py` (`PRODUCT_ORDER`, `FREEFORM_ORDER`).
   **Which fields exist** → `app/core/prompt/spec.py` (`PromptSpec`), filled by
   `from_request.product_spec` / `freeform_spec`. The persona (system
   instruction) → `prompts/schemas/sofa.json`; backdrop paragraphs → `app-v2/catalog.json`
   `backdrops[].prompt_en`; material nouns / specs → `catalog.json` `materials[]`.
2. **Which images attach, in what order** → `app/core/generator.plan_reference_slots`
   (and `plan_freeform_reference_slots`). Mirror any rule change in
   `frontend/src/wizard/request.js` `referenceBudget` so the UI's "N obrazów
   do modelu" stays truthful.
3. Run `pytest`. `tests/test_golden_prompts.py` fails with a diff for every
   case whose prompt, reference list or system instruction changed. If the
   change is intended: `pytest tests/test_golden_prompts.py --update-golden`,
   then **read `git diff tests/golden/`** — that diff is the change, and it
   goes into the same commit.
4. Measure before you argue: `scripts/eval_matrix.py --model <same model as the
   last baseline>`, then `scripts/eval_report.py compare <baseline> <run>`.
   Link the compare in the PR; copy the report into `docs/eval/`. The
   invariants above (1, 4, 8, 9) are things measurement already settled —
   do not re-learn them.
5. Never add a model id, price or cap outside `app-v2/models.json`, never a
   backdrop outside `catalog.json`, never a second place that decides the
   background (`tests/test_model_registry.py`, `tests/test_background.py`).
