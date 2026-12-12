# Opus Archive — Product Roadmap (`ROADMAP.md`)

> Living roadmap aligned with [PRODUCT.md](./PRODUCT.md).

---

## Completed Foundation (v0.1 – v0.4)

- [x] Core catalog database (Supabase PostgreSQL, FTS + `pg_trgm` fuzzy search, canonical deduplication)
- [x] Composer directory, composer profiles (`/composers/[slug]`), works index (`/works`), and Influence Graph & Analytics (`/explore`)
- [x] Dark Concert Hall theme (default) + Light Editorial toggle
- [x] Automated daily cloud sync (OpenOpus + MusicBrainz + Wikipedia/Wikidata metadata enrichment)
- [x] Imported custom Cello repertoire dataset (485 repertoire entries merged cleanly)
- [x] Public REST API v1 (`/api/v1/*`) with CORS and edge caching
- [x] Secure Admin Panel (`/admin`) with Supabase Auth, `app_metadata.role = 'admin'` RLS, full CRUD, and live `site_settings`
- [x] IMSLP MediaWiki API integration (`imslp_url` on composers & works, UI buttons, API fields, Admin editor, daily sync)
- [x] Server-backed `/works` search, instrument chips, IMSLP filter, and pagination across 20,000+ works

---

## Phase 0.5 — Data Hygiene & IMSLP Metadata Harvest ✅

- [x] Created `public.work_movements` with RLS and folded 2,832 movement rows cleanly under parent works (`scripts/hygiene-catalog.mjs`)
- [x] Prevented `sync-musicbrainz.mjs` from importing individual movements as standalone works
- [x] Added IMSLP `{{Work Info}}` wikitext harvester in `sync-imslp.mjs`
- [x] Expanded `CATALOG_REGEX` (`G.`, `MWV`, `TH`, `CT`, `FS`, `JB`, `WAB`, `TrV`, `FP`, `JW`, `MS`, `EG`)
- [ ] Optional polish: split `AdminPanel.tsx` into modular sub-components

---

## Phase 1 — Dedicated Work Pages & Movements ✅

- [x] Added unique SEO `slug` column + automatic Postgres trigger (`works_set_slug`)
- [x] Built `/works/[slug]` with dynamic SEO metadata, composer mini-card, IMSLP CTA, at-a-glance metadata grid, instrumentation, program notes, numbered `work_movements`, and related repertoire
- [x] Exposed `/api/v1/works/[slug]` with nested `movements` and `related_works`

---

## Phase 2 — Reference Recordings & IMSLP Score Editions ✅

- [x] Added `youtube_url`, `spotify_url`, `apple_music_url`, `recording_notes`, and structured `public.work_recordings`
- [x] Built `WorkListeningPanel` with unified inline YouTube / Apple Music / Spotify player and one-click platform links
- [x] Built `/api/v1/imslp/editions` (brace-balanced wikitext parser, 24h edge-cached) and `WorkImslpEditions` panel on `/works/[slug]`

---

## Phase 3 — Expanded Discovery, Graph & Analytics ✅

- [x] Upgraded `InfluenceGraph` on `/explore` with Composer Lineage Focus search, Era filter, and Nationality filter
- [x] Expanded `composer_relations` to 170+ verified historical lineages via Wikidata SPARQL
- [x] Added Duration presets, Key Signature selector, and Composition Period filters to `/works`

---

## Phase 4 — Musician Accounts & My Studio Workspace ✅

- [x] Created `public.user_repertoire`, `public.recital_programs`, and `public.recital_program_items` with strict `user_id = (select auth.uid())` RLS
- [x] Built `/studio` (**My Studio**) with Sign In / Sign Up / Email Login Link, Repertoire & Practice Tracker, and Recital Program Builder (Half I / Intermission / Half II, Print / Export PDF)

---

## Phase 5 — Platform, Interactive API Docs & SEO ✅ *(Custom Domain & Stripe Deferred)*

- [x] Built interactive API Docs & live playground at `/docs/api`
- [x] Built authenticated personal companion-app endpoints (`/api/v1/me/repertoire`, `/api/v1/me/programs`) scoped via Supabase Bearer JWT + RLS
- [x] Added dynamic `/sitemap.xml` and `/robots.txt`
- [ ] *(Later)* Attach custom domain & configure Stripe Checkout for Pro subscriptions

---

# v2 — Refinement, Discovery & Practice Expansion

## Phase 6 — Full Composer Enrichment & Catalog Polish ✅

- [x] Backfilled Wikimedia portraits (`avatar_url`), `birth_place`, and editorial Wikipedia bios
- [x] Completed IMSLP category + score-link sync across all composers (5,735+ works linked)
- [x] Folded opera scene/act sub-works into `public.work_movements` and normalized title whitespace

## Phase 7 — Global `⌘K` Search, Homepage Polish & Discovery Features ✅

- [x] Global `⌘K` / `Ctrl+K` Command Palette (`CommandPalette.tsx`) accessible from every page
- [x] Homepage *Masterwork of the Day*, *On This Day* birthdays spotlight, and Composer Directory *Random Discovery* default sort
- [x] *"Who Was Alive Then?"* Contemporaries lifespan overlap bar on `/composers/[slug]`
- [x] Community Favorite Edition & Recording likes (`public.work_edition_votes`)

## Phase 8 — Practice Session Timer, Weekly Stats & Studio UX Polish ✅

- [x] Built live Practice Stopwatch & Session Logger (`public.practice_sessions`) inside `/studio`
- [x] Built 7-day Practice Activity bar chart, active day streak, and session history log

## Phase 9 — Shareable Recital Program Links ✅

- [x] Added `is_public`, `share_slug`, and `performer_name` to `public.recital_programs`
- [x] Built `/programs/[slug]` public concert sheet view with Print / Save PDF button and IMSLP score links
- [x] Rebuilt `/explore` with Interactive Composer Avatar Knowledge Graph, Alluvial Flow Chart, and Lifespan Timeline

---

# v3 — World Stage, Excerpts Lab, Score Overlay Backbone & Movements 2.0

## Phase 10 — Interactive World Venues Map, Orchestras & Soloist Calendars (`/stage`) ✅

- [x] Built World Stage schema (`venues`, `performers`, `concert_events`, `concert_event_performers`, `concert_event_works`, `catalog_suggestions`)
- [x] Built interactive **MapLibre GL JS** Dark Matter vector atlas at `/stage`, dedicated venue season pages (`/stage/venues/[slug]`), and artist tour calendars (`/stage/artists/[slug]`)

## Phase 11 — Weekly Season Ingestion Pipeline & `/admin` Suggestions Inbox ✅

- [x] Built `scripts/sync-seasons.mjs` + `scripts/lib/season-parser.mjs` (`Schema.org MusicEvent`, `.ics`, NYPhil Open Data) scheduled via GitHub Actions
- [x] Built `/admin` **Stage & Inbox** moderation and live URL/iCal season importer (`/api/admin/import-season`)

## Phase 12 — Community Search Proposals & Open-Library Auto-Enrichment ✅

- [x] Built `/api/v1/suggest/lookup` & `/api/v1/suggest/submit` querying Wikipedia, OpenOpus, MusicBrainz, and IMSLP
- [x] Built global `SuggestCatalogModal` and `/admin` 1-click **Approve + Import Top Works & IMSLP**

## Phase 13 — World Stage 2.0: Top-100 Global Venues & Artist Tour Crawler ✅

- [x] Expanded `public.venues` to **100 iconic world concert halls & opera houses**
- [x] Built multi-tier concert/tour crawler (`Schema.org`, HTML schedule heuristics, Playwright fallback) and cross-source deduplication moderation in `/admin`

## Phase 14 — Calendar, Natural Search, Program Co-Pilot, Arrangements & Opera Companion ✅

- [x] Built interactive **Composer Birthdays & Memorial Calendar** (`/calendar`) with multi-year upcoming milestone anniversaries and emphasized *On This Day* homepage widget
- [x] Built **Natural Repertoire Search** (`/api/v1/repertoire/search`) and **Program Co-Pilot** (`/api/v1/programs/suggest`) inside `/studio` (with *Fresh Voices* & rarely performed repertoire options, zero visible gender tags)
- [x] Added **Arrangements & Transcriptions** linking (`original_work_id`, `arrangement_type`, arranger links), automated work deduplication (`/api/admin/dedup-works`), and program-note duplicate auditing (`/api/admin/audit-notes`)
- [x] Built **Opera Companion** (`opera_details`, `opera_roles`, `opera_numbers`) with Cast & Fach cards, Act-by-Act synopses, and Wikidata/Wikipedia auto-enrichment

## Phase 15 — Orchestral Excerpts Studio, Music Dictionary & Pro Metronome ✅

- [x] Built **Orchestral Excerpts & Audition Study** (`/excerpts`, `/excerpts/[slug]`) with interactive MusicXML score rendering, responsive zoom/line-break reflow, reference & masterclass video A–B looping, and gesture-driven bowing/fingering/slur/stamp editing
- [x] Built **Interactive Music Dictionary** (`/dictionary`, `/dictionary/[slug]`) with live hover/click popups across scores and movement headings
- [x] Built upgraded **Pro Metronome** (multiple sound profiles, subdivisions, visual screen-edge blink mode) and **Adaptive Cello Fingering Engine**

## Phase 16 — IMSLP Score Reader Backbone & Shared Overlay Layers ✅

- [x] Built canonical IMSLP file registry, fingerprinting (`SHA-256` + ink dHash), and shared bowing/fingering/cut overlay APIs (`/api/v1/scores/*`) to power external standalone score readers
- [x] Built **Unified Scores, Parts & Shared Overlay Layers** UI (`WorkImslpEditions.tsx`) with official batched `cdn.imslp.org` first-page thumbnails, instrument pills, smart sorting, inline correlated layers, and left-anchored hover previews
- [x] Built browser-local IndexedDB PDF vault (`pdf-local-vault.ts`) and **Floating Live PDF Overlay Previewer** (`ScorePdfPreviewModal.tsx`) with quick gesture snapping, strict edition-matched layer filtering, trackpad pinch-to-zoom, and admin-only Beta OMR toggle

## Phase 17 — Movements & Sections 2.0 & Exact Recording Chapters ✅

- [x] Redesigned `WorkMovementsSection` with **Architectural Proportion Bar**, **With Repeats / No Repeats** timing toggle (`duration_no_repeats_seconds`), **crisp engraved inline SVG clickable `MetronomeBadge`** with Web Audio tempo audition, aligned **`attacca ↓`** bridge seam, interactive Music Dictionary popups, and simplified `♡ Like` + `Listen` row actions
- [x] Added `movement_timestamps jsonb` on `work_recordings`, live YouTube chapter parser (`/api/v1/recordings/chapters`), `-15s`/`+15s` playback nudges, and admin 1-click **Pin exact start**
- [x] Upgraded `/api/admin/enrich-work` with outlier-resistant median & repeat-split recording durations plus Wikipedia + Workers AI movement musical metadata enrichment
- [x] Added **From Your Likes & Saved Repertoire** instrument/genre suggestion rail inside My Studio's Program Builder

---

# v4 — Living Concert Hall & Musician Community *(Planned Roadmap)*

> Goal: Transform Opus Archive from an editorial catalog into a persistent listening, deep study, and social musician workspace — built cleanly phase by phase.

---

## Phase 18 — Musician Profiles, Guided Onboarding & Personal Cabinet 2.0 ✅

**Why first:** Social reflections, community movement edit attribution, and tailored repertoire suggestions all depend on a clean musician identity and profile model.

- [x] **Database (`public.user_profiles`):**
  - Columns: `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`, `handle text UNIQUE`, `display_name text`, `role text` (`performer` | `student` | `conductor` | `composer` | `teacher` | `listener`), `primary_instruments text[]`, `favorite_eras text[]`, `bio text`, `avatar_url text`, `location text`, `onboarding_completed boolean DEFAULT false`, `is_public boolean DEFAULT true`, `created_at`, `updated_at`.
  - Strict RLS: public read when `is_public = true` (safe display fields only); owner full read/write via `(select auth.uid()) = user_id`.
- [x] **Guided Post-Signup Onboarding Flow (`MusicianOnboardingModal.tsx` & `/api/v1/me/profile`):**
  - Lightweight 3-step modal right after first sign-up (skippable): (1) Display Name & `@handle` + Musician Role, (2) Primary Instrument(s), (3) Favorite Eras + Bio + Public Profile toggle.
- [x] **Personal Cabinet 2.0 (`/studio`):**
  - Clean header profile bar with initials medallion + Edit Profile modal, unified tabs for **Repertoire & Likes**, **Practice Timer & Stats**, **Recital Programs**, and **Score Layers**.
  - Public musician profile page (`/musicians/[handle]`) showcasing public recital programs and shared score overlay layers, plus signed-in initials badge in the Navbar.

---

## Phase 19 — Per-Movement Provenance & Deep Study Drawer 🔜

**Why second:** Deepens the scholarly heart of every work page and introduces structured community editing before wiring social listening on top.

- [ ] **Database (`public.work_movements` expansion + `public.movement_edit_suggestions`):**
  - Add nullable columns to `work_movements`:
    - `year_composed integer` (e.g. when a movement was completed in a different year than the full work)
    - `date_completed text` (flexible scholarly date, e.g. `"July 1894"`, `"August 12, 1808"`)
    - `composition_city text` (e.g. `"Steinbach am Attersee"`, `"Vienna"`, `"Heiligenstadt"`)
    - `historical_context text` (rich narrative on genesis, sketches, revisions, premiere reception)
    - `musicological_analysis text` (deep essay on harmony, thematic development, orchestration, and performance practice)
    - `form_sections jsonb` (structured formal landmarks, e.g. `[{ "label": "Exposition", "measures": "mm. 1–124", "key": "C minor", "summary": "..." }]`)
    - `analysis_sources jsonb` (attributed references/links, e.g. Wikipedia section, program notes, IMSLP)
  - Create `public.movement_edit_suggestions` (or extend `catalog_suggestions`) so signed-in users can propose movement dates, cities, form landmarks, or analysis paragraphs for admin review.
- [ ] **Slide-Over "Deep Study" Drawer (`MovementDeepStudyDrawer.tsx`):**
  - Crisp **`Deep Study`** button on each movement row (and subtle provenance badge like `1807 · Vienna` whenever a movement's year/city differs from or enriches the parent work).
  - Opens as a floating right-side drawer on `/works/[slug]` with a shareable `?movement=2` URL param (keeping the movement list and persistent player seamlessly accessible).
  - Displays: (1) Provenance & Musical Vitals strip, (2) Interactive **Formal Architecture Map** (`form_sections` with clickable dictionary terms & measure ranges), (3) **Musicological Analysis & Orchestration**, (4) **Historical Context**, (5) **Sources**, and (6) **Suggest an Edit / Add Insight** button + Admin inline editor.
- [ ] **Multi-Source Movement Deep Enrichment (`/api/admin/enrich-work` + dedicated `/api/admin/enrich-movement`):**
  - Fetch full Wikipedia *"Structure"* / *"Movements"* / *"Composition"* subsections + Wikidata properties + IMSLP notes, synthesize structured `year_composed`, `date_completed`, `composition_city`, `form_sections`, `historical_context`, and `musicological_analysis` with strict no-hallucination guards and source attribution.

---

## Phase 20 — Persistent Site-Wide Docked Player & Score-Synced Auto-Turning Follower 🔜

**Why third:** Unlocks uninterrupted listening across the entire website, provides the live running playback engine for timestamped reflections, and bridges YouTube recordings directly with our local IMSLP PDF score viewer for true two-way score following.

- [ ] **Global Player Context (`GlobalPlayerProvider.tsx` mounted in root `src/app/layout.tsx`):**
  - Holds active track/recording state (`work`, `recording`, `movements`, `landmarks`, `platform`, `isPlaying`, `currentTimeSeconds`, `durationSeconds`, `activeMovementNumber`), surviving Next.js App Router client navigation seamlessly.
  - Exposes `playRecording(...)`, `jumpToMovement(...)`, `jumpToLandmark(...)`, `togglePlay()`, `seekTo(seconds)`, and `nudge(delta)`.
- [ ] **Compact Fixed Bottom Dock (`SitePlayerDock.tsx`):**
  - Slim, concert-hall dark glass bar docked cleanly at the bottom of every page whenever audio is active:
    - Left: Work link + Recording performers + live active Movement & Rehearsal Letter pill (`II. Adagio · [C] Second Theme`).
    - Center: Play/Pause, `-15s` / `+15s` nudges, **live running scrubber timeline** partitioned by exact movement & landmark markers, and current time / total duration.
    - Right: Expand/collapse **Mini-Video Popout** (keeps YouTube iframe visible per YouTube ToS while browsing scores, Deep Study drawers, or other works), platform switcher (`YouTube` / `Apple Music` / `Spotify`), and Close button.
- [ ] **Score-Synced Rehearsal Letters, Form Landmarks & Auto-Turning Score Follower (Decoupled 3-Layer Schema):**
  - `public.work_landmarks`: Canonical work-level landmarks shared across all editions & recordings — rehearsal letters/numbers (`A`, `B`, `C`, `[1]`, `[2]`), measure numbers (`m. 90`), and formal sections (`Orchestral Exposition`, `Solo Entrance`, `Second Theme`, `Development`, `Recapitulation`, `Cadenza`, `Coda`), linked to `work_id` + `movement_id`.
  - `public.recording_landmark_times`: Maps `(recording_id, landmark_id) → timestamp_seconds`, authored rapidly via a **"Tap-to-Sync"** mode while listening (tap each landmark on the beat to capture its exact recording timestamp).
  - `public.score_file_landmarks`: Maps `(score_file_id, landmark_id) → (page_number, x_ratio, y_ratio)`, authored with a **Rehearsal Letter / Section Stamp tool** inside `ScorePdfPreviewModal.tsx`.
  - **Bi-Directional Auto-Turn inside Floating Score Preview (`ScorePdfPreviewModal.tsx`):**
    - Dock a sleek collapsible **YouTube PiP Player** in the corner of the floating PDF viewer with clickable movement / rehearsal letter / form section chips along the top.
    - **Score → Audio:** Click `[C]` or `Development` on the PDF (or top chip bar) to jump YouTube straight to that exact timestamp.
    - **Audio → Score:** As YouTube playback crosses each stamped landmark, the PDF **automatically turns to the corresponding page** and highlights the rehearsal mark/section on the page — working across *every* combination of synced recording and synced IMSLP full score or orchestral part!

---

## Phase 21 — Live Running Timeline & Timestamped Social Reflections 🔜

**Why fourth:** Layers community listening and musician insights directly onto the persistent running timeline and movement Deep Study drawer.

- [ ] **Database (`public.recording_reflections` + `public.reflection_likes`):**
  - `recording_reflections`: `id`, `recording_id REFERENCES work_recordings(id) ON DELETE CASCADE`, `work_id REFERENCES works(id) ON DELETE CASCADE`, `movement_id REFERENCES work_movements(id) ON DELETE SET NULL`, `user_id REFERENCES auth.users(id) ON DELETE CASCADE`, `timestamp_seconds integer NOT NULL`, `end_timestamp_seconds integer` (optional passage span), `category text` (`listening` | `musicology` | `performance` | `question`), `instrument_tag text`, `body text NOT NULL`, `parent_id bigint REFERENCES recording_reflections(id) ON DELETE CASCADE` (for threaded replies), `is_hidden boolean DEFAULT false`, `created_at`, `updated_at`.
  - Strict RLS: public read (`is_hidden = false`), authenticated insert (`(select auth.uid()) = user_id`), owner update/delete, admin moderation (`app_metadata.role = 'admin'`).
- [ ] **SoundCloud-Style Live Timeline Pins:**
  - Render subtle glowing gold/category-colored avatar dots along the live playback scrubber in `SitePlayerDock` (and `WorkListeningPanel`).
  - As playback crosses a reflection's timestamp, a non-intrusive live toast/bubble smoothly reveals the note (with a toggleable **Show Live Reflections** switch so listeners can opt into a distraction-free concert mode anytime).
  - **1-Click "Drop Reflection at `07:34`"** button right on the player bar captures the exact live YouTube timestamp, auto-detects the current `movement_id` from chapter boundaries, lets the user pick a tag (*Listening*, *Musicology*, *Performance Tip*, *Question*), and pins it instantly.
- [ ] **Cross-Surfacing & Moderation:**
  - Reflections tagged to a movement automatically appear inside a **Community Reflections** tab in that movement's **Deep Study Drawer** (each showing its clickable timestamp badge like `▶ 7:34 · Kleiber 1975` that jumps playback straight to that moment!).
  - Full moderation queue & report flag in `/admin`, plus **"My Reflections"** history inside Personal Cabinet 2.0.
