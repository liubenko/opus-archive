# Opus Archive — Agent Implementation Plan

> Ready-to-execute engineering brief for **Claude Code**, **Codex**, **Antigravity**, or any coding agent working on `opus-archive`.
> **Read first:** `AGENTS.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, and `ROADMAP.md`.

---

## 0. Mandatory Guardrails & Parallel Workflow

Before running any command or editing any file:
1. **Supabase Lock:** Only ever target project `composers` (`iyfzoobqtegrrvexcqkk`). Never touch `vere-music-hub` (`qcfbchhqiaiqfvcawwjd`) or `liubenko's Project` (`udbxudokxlffozvpzdyp`).
2. **Approval Gates:** Ask the user **before** running any Supabase DDL migration / mutating SQL, pushing to `main`, or running `npm run deploy:vinext`.
3. **Mandatory Postgres `GRANT`s & RLS:** Every new table created via SQL migration must include explicit `GRANT SELECT/INSERT/UPDATE/DELETE/ALL` statements (`anon`, `authenticated`, `service_role`) and wrap `auth.uid()` / `auth.jwt()` in `(SELECT ...)`.
4. **Worktree Isolation:** Always work on a dedicated branch or `git worktree` off `origin/main` so agents can execute independent milestones in parallel without clobbering files:
   ```bash
   git fetch origin
   git worktree add ../opus-<milestone-slug> -b <branch-name> --no-track origin/main
   ```
5. **Product & UI Invariants:**
   - Preserve Dark Concert Hall default (`#12110f` / `#161411`, `#d4af6a` gold, `#f3efe6` parchment) + Light Editorial mode (`dark:` variants).
   - No `tailwindcss-animate` classes (`animate-in`, `fade-in`); use plain CSS transitions / `@keyframes` in `src/app/globals.css`.
   - Keep PDF OMR gated behind admin beta flag (`opus_admin_pdf_omr_beta_v1`) and YouTube iframe visibly rendered while playing.
6. **Definition of Done (Every Milestone):**
   - `npm run check` passes (types, tests and build), with a test for new logic in `src/lib/`.
   - Update `docs/ARCHITECTURE.md` / `ROADMAP.md` if architecture or phases changed.
   - Summarize modified files, verification output, and any pending SQL migrations before asking to merge or deploy.

---

## Milestone 1 — World Stage Crawler Observability & Shared Ticketing Adapters

- **Suggested branch:** `feat/world-stage-adapters`
- **Goal:** Replace brittle HTML regex scraping across the Top 100 venues with structured platform adapters and surface sync health in `/admin`.

### Key Files
- `scripts/sync-seasons.mjs`
- `scripts/lib/season-parser.mjs`
- `scripts/lib/polite-fetcher.mjs`
- `scripts/data/top-100-venues.mjs`
- `src/components/admin/AdminPanel.tsx` (and `AdminWorldStageTab`)
- `supabase/` (new migration reference file)

### Tasks
1. **Sync Health Schema (requires user approval before applying):**
   - Add sync telemetry columns to `public.venues` (or a new `public.venue_sync_logs` table with explicit `GRANT`s + admin RLS): `last_sync_status` (`ok` | `empty` | `blocked` | `error`), `last_event_count`, `consecutive_failures`, `last_error`, `last_tier_used`.
   - Update `scripts/sync-seasons.mjs` to record these metrics on every venue/artist crawl run instead of only logging to stdout.
2. **Admin Health Dashboard:**
   - In `AdminWorldStageTab`, add a filterable health view (e.g., *Healthy / 0 Events / Blocked*) showing `feed_type`, `last_synced_at`, `last_event_count`, and `last_error` so failing halls are immediately visible.
3. **Modular Adapter Registry (`scripts/adapters/`):**
   - Refactor the hardcoded `nyphil_json`, `kyiv_phil_wp`, and `wp_restservice` branches in `scripts/sync-seasons.mjs` into a clean registry (`scripts/adapters/index.mjs`) keyed by `venues.feed_type`.
   - Use **`reverse-api-engineer`** locally at dev-time (never in GitHub Actions CI) with `--output-language javascript` to discover the hidden JSON/GraphQL/search endpoints for shared ticketing/CMS platforms powering multiple Top 100 venues (prioritize **Tessitura**, **Spektrix**, **WordPress Events / Tribe**, and **Algolia** search backends).
   - Commit clean, dependency-free `fetch()` adapters under `scripts/adapters/` that reuse `politeSession` from `scripts/lib/polite-fetcher.mjs` (preserving cookie jars, jitter, circuit breaker, and Firecrawl fallback).

### Verification
- **Writes to the production database, so ask the user first:** run `node scripts/sync-seasons.mjs --url=<target_venue_url> --no-jitter` on each new adapter and confirm structured events, performers, and works stage cleanly without duplicates.
- Run `npx tsc --noEmit` and `npm run build:vinext`.

---

## Milestone 2 — Rebase & Merge Viritura Excerpts Engine

- **Suggested branch:** `feat/viritura-excerpts` (existing branch at commit `f276274`, only on the user's Mac until it is pushed, so a cloud agent can't see it)
- **Goal:** Bring the existing read-only Viritura MNX `"Follow recording (Beta)"` view cleanly onto `main`.

### Key Files
- Existing commit `f276274` (`src/components/VirituraExcerptScore.tsx`, `src/lib/viritura.ts`, `src/vendor/viritura-musicxml/`, `scripts/copy-score-engine-assets.mjs`, `src/components/ExcerptStudioClient.tsx`, `src/components/ExcerptPracticePlayer.tsx`)
- `package.json`, `cloudflare.config.ts`, `next.config.ts`

### Tasks
1. Create a worktree from `feat/viritura-excerpts` and rebase onto `origin/main`, resolving any conflicts in `package.json`, `docs/ARCHITECTURE.md`, and `ExcerptStudioClient.tsx`.
2. Verify pinned exact versions of `@viritura/score-engine`, `@viritura/score-viewer`, and `@viritura/score-viewer-react` (0.x pre-1.0 packages must stay pinned).
3. Ensure `scripts/copy-score-engine-assets.mjs` runs automatically before `dev`, `dev:vinext`, `build`, and `build:vinext`, copying `wasm/`, `fonts/`, and `score-engine.worker.js` to `public/score-engine/<version>/` (git-ignored).
4. Verify CSP headers (if configured) allow `'wasm-unsafe-eval'`, module workers, and the `fonts/` directory.

### Verification
- `npx tsc --noEmit` and `npm run build:vinext`.
- Test `/excerpts/[slug]` locally: toggle between **Annotate** and **Follow recording (Beta)**, confirm synced gold playhead, click-a-bar seeking, and graceful fallback when `NEXT_PUBLIC_VIRITURA_RENDERER=off`.

---

## Milestone 3 — Unify Excerpts Annotation & Cello Fingering onto Viritura MNX

- **Suggested branch:** `feat/viritura-excerpts-annotate` *(depends on Milestone 2)*
- **Goal:** Eliminate the dual-renderer split in Excerpts by porting note-bound markings and the Cello Fingering Solver off OSMD onto `@viritura/score-engine`.

### Key Files
- `src/components/InteractiveScoreStage.tsx`
- `src/components/VirituraExcerptScore.tsx`
- `src/lib/viritura.ts`
- `src/lib/cello-fingering.ts`
- `src/lib/excerpts.ts`

### Tasks
1. Map `@viritura/score-engine`'s geometry, hit-testing, and stable part/measure/note identifiers to the `ExtractedScoreNote` and `MeasureLayout` interfaces currently populated by OSMD in `InteractiveScoreStage.tsx`.
2. Mount the existing SVG annotation overlay (Quick Gesture bowings/fingerings, slurs with 3-point handles, stamps, freehand, highlighter, masterclass comment pins, and Ghost Cello Fingering suggestions) over the Viritura canvas with measure/note-anchored coordinates.
3. Preserve backward compatibility with existing saved `ScoreAnnotation` records in Supabase.
4. Once visual and interaction parity is verified across desktop and mobile, remove `opensheetmusicdisplay` from `package.json`.

### Verification
- Confirm existing saved annotations render aligned across zoom/resize reflow.
- Confirm Quick Gesture snapping, Ghost Cello Fingering pinning/learning, and Dictionary/Tempo hover popups all work without OSMD.
- `npx tsc --noEmit` and `npm run build:vinext`.

---

## Milestone 4 — Native MNX / MusicXML Import, Scorelint & Lightweight Excerpt Composer

- **Suggested branch:** `feat/mnx-excerpt-composer` *(depends on Milestone 2)*
- **Goal:** Let musicians publish/edit short orchestral excerpts and study passages on-site without rebuilding a full notation DAW.

### Key Files
- `src/app/excerpts/` & `src/components/ExcerptStudioClient.tsx`
- `src/lib/viritura.ts`
- `src/vendor/viritura-musicxml/`

### Tasks
1. **Native `.mnx` / `.musicxml` / `.mxl` Import & Round-Trip:**
   - Allow uploading `.mnx`, `.musicxml`, or `.mxl` directly in the Excerpts Studio (converting MusicXML → MNX client-side via the vendored converter) and exporting `.mnx` so musicians can round-trip full scores in `app.viritura.com` or MuseScore 4.7+.
2. **In-Browser Validation (`@viritura/scorelint-wasm`):**
   - Integrate `@viritura/scorelint-wasm` to run non-blocking musical hygiene checks (clef/range warnings, beaming, chromatic spelling) on uploaded or edited excerpts before saving.
3. **Focused Excerpt Composer (Scoping Rule: Keep Small):**
   - Build a lightweight **Excerpt Editor** for 1–2 staves (8–32 bars): add/edit measures, clef/key/time signature, pitch + duration entry, dynamics/articulations, and live re-engraving via `@viritura/score-engine` on every MNX state change.
   - Explicitly **do not** build full orchestral condensing, multi-voice engraving engines, or custom playback soundfonts—defer full-score authoring to Viritura/MuseScore round-trip.

### Verification
- Create a 4-bar excerpt from scratch in-browser, run Scorelint, save, reload, and verify playback/annotation compatibility.
- Export `.mnx` and re-import without data loss.
- `npx tsc --noEmit` and `npm run build:vinext`.

---

## Milestone 5 — Music-Stand PWA Mode (Offline Stand + Wake Lock + Pedal Support)

- **Suggested branch:** `feat/score-stand-pwa` *(independent — can run in parallel with Milestones 1–4)*
- **Goal:** Make the local IMSLP PDF vault (`ScorePdfPreviewModal.tsx`) and Practice Metronome usable on an iPad/tablet music stand in rehearsal.

### Key Files
- `src/components/ScorePdfPreviewModal.tsx`
- `src/lib/pdf-local-vault.ts`
- `src/lib/score-folder.ts`
- `public/manifest.webmanifest` (new)
- Service Worker registration helper

### Tasks
1. **PWA Manifest & Offline Shell:** Add `manifest.webmanifest`, icons, and a minimal Service Worker that caches app shell + static assets + WASM/font files so previously saved IndexedDB PDFs and layers open offline.
2. **Screen Wake Lock:** Request `navigator.wakeLock.request("screen")` automatically while `ScorePdfPreviewModal` is in fullscreen or while the metronome/auto-turn is running, releasing cleanly on exit/visibility change.
3. **Bluetooth Page-Turner Pedal Support:** Map standard pedal key events (`ArrowRight`/`PageDown`/`Space` → next page, `ArrowLeft`/`PageUp` → previous page) cleanly in fullscreen reading mode while ensuring they never fire while typing in inputs or actively drawing annotations.

### Verification
- Test offline reload in Chrome DevTools (Network → Offline) with a saved PDF in IndexedDB.
- Test keyboard/pedal navigation in fullscreen reading vs. annotation mode.
- `npx tsc --noEmit` and `npm run build:vinext`.

---

## Milestone 6 — Codebase Hygiene & Mega-Component Decomposition (Pre-Phase 22)

- **Suggested branch:** `refactor/score-and-admin-split` *(best run after Milestones 2–3 or on untouched files)*
- **Goal:** Reduce maintenance friction before Phase 22 UI/UX Polish.

### Key Files
- `src/components/InteractiveScoreStage.tsx` (~1,500+ lines)
- `src/components/ScorePdfPreviewModal.tsx`
- `src/components/admin/AdminPanel.tsx`

### Tasks
1. Extract pure hooks and presentational subcomponents (e.g., `useScoreAnnotations`, `useScoreHotspots`, `ScoreAnnotationToolbar`, `ScoreSelectedInspector`) without changing user-facing behavior.
2. Split `AdminPanel.tsx` tabs into lazy-loaded tab modules (already tracked as optional polish in `ROADMAP.md` Phase 0.5).
3. Audit the 25+ local/remote branches with `git branch --merged origin/main` and present a cleanup list to the user before deleting any branches.

### Verification
- Zero functional regressions, `npx tsc --noEmit`, `npm run build:vinext`.

---

## Quick Prompt Template to Start an Agent Session

Copy-paste this into **Claude Code**, **Codex** or **Antigravity**:

> Read `AGENTS.md`, `CLAUDE.md`, and `docs/AGENT_IMPLEMENTATION_PLAN.md`. Execute **Milestone [N]** in a new `git worktree` off `origin/main`. Follow all Supabase and deploy approval gates, run `npm run check` when finished, and summarize the changes and any SQL migrations waiting for my approval.
