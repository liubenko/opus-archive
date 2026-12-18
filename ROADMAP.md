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

## Phase 19 — Per-Movement Provenance & Deep Study Drawer ✅

**Why second:** Deepens the scholarly heart of every work page and introduces structured community editing before wiring social listening on top.

- [x] **Database (`public.work_movements` expansion + `public.movement_edit_suggestions`):**
  - Added nullable provenance & deep study columns (`year_composed`, `date_completed`, `composition_city`, `historical_context`, `musicological_analysis`, `form_sections jsonb`, `analysis_sources jsonb`) on `work_movements`, plus `public.movement_edit_suggestions` with strict RLS & grants for community editorial proposals.
- [x] **Slide-Over "Deep Study" Drawer (`MovementDeepStudyDrawer.tsx`):**
  - Added per-movement provenance pills (`Summer 1878 · Pörtschach am Wörthersee`, `1804–1807 · Vienna & Heiligenstadt`) and a **`Deep Study`** trigger on every movement row opening a floating right-side drawer with shareable `?movement=N` permalinks, **Formal Architecture Map** (rehearsal marks, measure ranges, keys, summaries), **Musicological Analysis**, **Historical Context**, **Sources**, Admin inline editor + pending suggestion review queue, and Community **"Suggest Edit"** workflow.
- [x] **Multi-Source Movement Deep Enrichment (`/api/admin/enrich-movement` & `/api/admin/enrich-work`):**
  - Fetches full Wikipedia extracts + IMSLP references and synthesizes structured provenance, form architecture, historical genesis, and musicological analysis with source attribution (seeded live on Brahms Violin Concerto & Beethoven Symphony No. 5).

---

## Phase 20 — Persistent Site-Wide Docked Player & Score-Synced Auto-Turning Follower ✅

**Why third:** Unlocks uninterrupted listening across the entire website, provides the live running playback engine for timestamped reflections, and bridges YouTube recordings directly with our local IMSLP PDF score viewer for true two-way score following.

- [x] **Global Player Context (`GlobalPlayerContext.tsx` mounted in root `src/app/layout.tsx`):**
  - Persists active playback state (`work`, `recording`, `movements`, `landmarks`, `recordingLandmarkTimes`, `platform`, `isPlaying`, `currentTimeSeconds`, `durationSeconds`, `activeChapter`, `activeLandmark`) seamlessly across Next.js App Router navigation.
- [x] **Compact Fixed Bottom Dock (`SitePlayerDock.tsx`):**
  - Concert-hall dark glass dock fixed at the bottom across all pages with a YouTube ToS-compliant expandable mini-video popout, live running scrubber timeline with movement & landmark pins, `-15s`/`+15s` nudges, clickable **Movements** / **Letters & Sections** switcher, and live **Tap-to-Sync** timestamp stamper.
- [x] **Score-Synced Rehearsal Letters, Form Landmarks & Auto-Turning Score Follower (`work_landmarks`, `recording_landmark_times`, `score_file_landmarks`, `/api/v1/works/[slug]/landmarks`):**
  - Seeded canonical rehearsal marks & formal landmarks on Brahms Violin Concerto & Beethoven Symphony No. 5.
  - Wired **Auto-Turn ON/OFF**, clickable landmark jump chips, and the **Stamp Mark** PDF overlay tool directly into `ScorePdfPreviewModal.tsx` — clicking a boxed rehearsal badge on the score jumps YouTube playback to that exact bar, and playing YouTube auto-turns PDF pages as each stamped mark is crossed.

---

## Phase 21 — Live Running Timeline & Timestamped Social Reflections ✅

**Why fourth:** Layers community listening and musician insights directly onto the persistent running timeline and movement Deep Study drawer.

- [x] **Database (`public.recording_reflections` + `public.reflection_likes`):**
  - Created `recording_reflections` and `reflection_likes` with strict RLS, Postgres `GRANT`s, threaded replies (`parent_id`), report counters, moderation flags (`is_hidden`), and flagship seeds on Brahms Violin Concerto & Beethoven Symphony No. 5.
- [x] **SoundCloud-Style Live Timeline Pins & Composer (`SitePlayerDock.tsx`, `/api/v1/reflections`):**
  - Rendered category-colored reflection pins along the live scrubber (`Listening`, `Performance`, `Musicology`, `Question`), auto-revealing live reflection bubbles as playback crosses each timestamp (with toggleable **Notes ON/OFF** distraction-free concert mode), a **Notes** strip tab, and a **1-Click "Drop Note at `mm:ss`"** composer.
- [x] **Cross-Surfacing & Moderation:**
  - Added **Community Reflections** tab inside `MovementDeepStudyDrawer.tsx` (`MovementReflectionsPanel.tsx`) with clickable `▶ mm:ss · Recording` jump pills, likes, threaded replies, and report flags.
  - Added **My Reflections** tab inside Personal Cabinet 2.0 (`MusicianStudio.tsx`) and **Reflections Moderation** queue inside `/admin` (`AdminReflectionsPanel.tsx`).

---

## Phase 22 — Comprehensive UI/UX Polish & Visual Design Refinement Pass 🔜

**Goal:** Dedicated visual craft pass across the entire platform now that all v4 features are in place — harmonizing spacing, typography, visual hierarchy, mobile/wide-screen layouts, and interactive animations across:
- Persistent Bottom Player Dock (`SitePlayerDock.tsx`) & YouTube mini-video framing
- Work Detail Page (`WorkListeningPanel.tsx`, `WorkMovementsSection.tsx`, `WorkImslpEditions.tsx`)
- Floating Score PDF Preview Modal (`ScorePdfPreviewModal.tsx`) & Rehearsal Stamp strip
  - [x] Shared desktop reading and writing rail, floating controls over zoomed scores, open-centre gesture wheel and live symbol previews
  - [x] Mac annotation pass with responsive page fit, trackpad zoom, separate ink and tool menus, temporary layer feedback, and an animated gesture practice staff
- Deep Study Drawer (`MovementDeepStudyDrawer.tsx`) & Personal Cabinet (`MusicianStudio.tsx`)
