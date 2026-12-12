# Opus Archive — Product Specification (`PRODUCT.md`)

> **A musician-first classical music catalog, score & excerpt study platform, listening room, and public data API.**
>
> Live: [opus-archive.mykolaliubenko.workers.dev](https://opus-archive.mykolaliubenko.workers.dev) *(custom domain planned)*  
> Repository: [github.com/liubenko/opus-archive](https://github.com/liubenko/opus-archive)

---

## 1. Vision & Positioning

Classical musicians, conservatory students, conductors, and chamber ensembles constantly juggle fragmented tools: IMSLP for scores, Wikipedia for dates and program notes, YouTube/Spotify/Apple Music for reference recordings, paper notebooks for bowings/fingerings, and spreadsheets for repertoire tracking and concert timing.

**Opus Archive** unifies these workflows into three complementary pillars:
1. **Flagship Web App & Musician Studio** — An editorial-grade classical catalog, score overlay backbone, orchestral excerpts lab, listening room, and recital planner for discovering repertoire, studying movements and scores, auditioning benchmark recordings, and collaborating with fellow musicians.
2. **Living Concert Hall & Community (v4)** — A persistent site-wide listening bar with live SoundCloud-style timestamped reflections anchored to specific recordings, deep per-movement musicological study drawers with community-proposed edits, and personalized musician profiles & onboarding.
3. **Public Classical Data & Score Overlay API (`/api/v1`)** — A clean, structured, CORS-enabled JSON API powering standalone score readers, companion practice apps, and third-party music tools.

---

## 2. Target Audience

- **Primary:** Performing classical musicians, orchestral players, conservatory students, conductors, chamber ensembles, and teachers researching repertoire, movement structure, scores/bowings, instrumentation, and concert programming.
- **Secondary:** Engaged classical listeners who want structured listening guides, interactive musical term definitions, and timestamped musical commentary synced to benchmark recordings.
- **Tertiary:** Developers and musicians building standalone score readers or companion practice apps on top of `/api/v1`.
- **Instrument Scope:** All classical repertoire (Medieval through Contemporary), enhanced with **deep natural-language & scoring search** (e.g., *"romantic cello sonata 20–30 min"*, Solo Cello, Cello & Piano, Violin, Piano, String Quartet, Chamber, Concerto, Opera, Orchestral).

---

## 3. Business Model (Freemium)

### Free Tier — *Open Public Archive & Starter Musician Workspace*
- Full catalog access (composers, works, catalog systems, eras, nationalities, arrangements, opera companions, and structured movements)
- Global `⌘K` / `Ctrl+K` command-palette search, Natural Repertoire Search, Composer Birthdays & Memorial Calendar (`/calendar`), and server-paginated `/works` index
- Dedicated Composer pages (with *Contemporaries Lifespan Overlap*) and SEO Work pages (`/works/[slug]`) featuring:
  - **Movements & Sections 2.0:** Architectural proportion bar, *With Repeats / No Repeats* timing toggle, crisp engraved SVG clickable metronome badges, aligned `attacca` connectors, interactive Music Dictionary popups, direct per-recording chapter playback, and one-click `♡ Like`
  - **Reference Recordings:** Multi-platform inline player (YouTube, Apple Music, Spotify) with automatic YouTube chapter extraction, `-15s`/`+15s` nudges, and community likes
  - **Scores, Parts & Shared Overlay Layers:** Verified IMSLP edition browser with official page-1 thumbnails, browser-local IndexedDB PDF vault, and floating live PDF overlay previewer with bowings/fingerings/slurs/spanners
  - **Opera Companion:** Dramatic profile, cast/fach roles, act-by-act synopses, and signature numbers
  - **Arrangements & Transcriptions:** Explicit links between original works and transcriptions/arrangements
- **Orchestral Excerpts & Audition Study (`/excerpts`):** Interactive MusicXML score reader, masterclass & reference playback with A–B looping, upgraded pro metronome, gesture bowing/fingering editor, and adaptive cello fingering engine
- **Interactive Music Dictionary (`/dictionary`):** Linked definitions, pronunciations, technique tips, and cross-references across scores and movement headings
- **Interactive Composer Knowledge Graph & Timeline (`/explore`)** and **World Stage Atlas (`/stage`)**
- Public read-only REST API (`/api/v1/*`) with interactive playground (`/docs/api`)
- **Starter Musician Workspace (`/studio`):** Musician profile & guided onboarding, liked works/movements feeding *"From Your Likes"* program suggestions, starter repertoire tracker (20 works), Practice Timer, and 1 shareable recital program

### Pro Tier — *Unlimited Musician Workspace*
- **Unlimited Personal Repertoire, Likes & Practice Analytics** — unlimited works across *Learning*, *Performance Ready*, *Performed*, and *Wish List*, plus full practice history & weekly stats
- **Unlimited Recital & Concert Program Builder + Program Co-Pilot** — unlimited programs, AI/musicology-curated Half I / Half II suggestions, auto-summed stage timing, branded PDF export, and shareable `/programs/[slug]` concert sheets
- **Unlimited Private & Ensemble Score Overlay Layers** — fork, author, and share bowing/fingering/cut layers synced to exact IMSLP PDF fingerprints
- **Sync & Export** — CSV/JSON export and authenticated `/api/v1/me/*` access for companion apps and standalone score readers

---

## 4. Current State (Shipped Foundation — v1 through v3.5)

| Layer | Current Implementation |
| --- | --- |
| **Frontend** | Next.js App Router, React 19, TypeScript, Tailwind CSS v4, Dark Concert Hall (default) + Light Editorial theme |
| **Hosting** | Cloudflare Workers via `vinext` (`force-dynamic`, `env.ASSETS` + `env.AI` Workers AI binding) |
| **Database** | Supabase PostgreSQL (`composers` project) with `pg_trgm` fuzzy search, full-text `tsvector` indexes, canonical deduplication triggers, and strict RLS |
| **Catalog Scale** | 326+ composers · 20,166+ clean top-level works · structured movements with repeat variants · 170+ lineage connections · 5,735+ verified IMSLP score links |
| **Study & Score Engine** | Orchestral Excerpts (`/excerpts`), Music Dictionary (`/dictionary`), IMSLP Canonical PDF Index + Shared Overlay Layers (`/api/v1/scores/*`), local IndexedDB PDF vault, floating live PDF previewer |
| **World Stage** | 100 global concert halls & opera houses (`venues`), orchestras & soloists (`performers`), season calendars (`concert_events`), MapLibre GL JS atlas (`/stage`), and weekly automated season ingestion |
| **Public API** | `/api/v1/*` including `composers`, `works`, `movements`, `repertoire/search`, `programs/suggest`, `recordings/chapters`, `imslp/editions`, `scores/*`, `graph`, `stage`, and authenticated `/api/v1/me/*` |
| **Admin Console** | `/admin` gated by Supabase Auth + `app_metadata.role = 'admin'` RLS; CRUD for Catalog, World Stage & Suggestions Inbox, URL/iCal season importer, duplicate merger, program note auditor, and `site_settings` |

---

## 5. Planned Next Evolution — v4: Living Concert Hall & Musician Community

See [ROADMAP.md](./ROADMAP.md) Phases 18–21 for detailed engineering specs:
1. **Musician Profiles, Guided Onboarding & Personal Cabinet 2.0 (Phase 18):** Dedicated `user_profiles` (display name, `@handle`, primary instruments, musician role, bio, avatar), post-signup onboarding flow that personalizes Studio/repertoire defaults, and a unified Personal Cabinet for Likes, Recital Programs, Shared Score Layers, and Reflections.
2. **Per-Movement Provenance & Deep Study Drawer (Phase 19):** Per-movement `year_composed`, `date_completed`, and `composition_city` (capturing movements written in different years/cities), plus a slide-over **Deep Study** drawer (`?movement=N` permalink) with full historical genesis, form/structural landmark breakdown, multi-source enrichment, admin editor, and community **"Suggest Movement Edit / Analysis"** submissions.
3. **Persistent Site-Wide Docked Player (Phase 20):** Root-mounted global player dock that stays fixed at the bottom across navigation, with an expandable ToS-compliant mini-video popout for YouTube, live movement chapter strip, `-15s`/`+15s` nudges, and Apple Music / Spotify handoff.
4. **Live Running Timeline & Timestamped Social Reflections (Phase 21):** SoundCloud-style timestamped user comments anchored to `(recording_id, timestamp_seconds)` with optional movement/section tags and category filters (*Listening*, *Musicology*, *Performance Tip*, *Question*), surfacing live as playback crosses each moment and inside the movement's Deep Study drawer.

---

## 6. Core Architecture Principles

1. **Zero Duplicate Records:** All ingestion pipelines share canonical normalization (`scripts/lib/dedup.mjs`), unique external IDs (`openopus_id`, `musicbrainz_id`), and database-enforced `canonical_key` constraints.
2. **Musician-Grade Metadata:** Every work and movement targets verified scholarly data — composition dates/cities, keys, meters, engraved metronome markings, standard vs. no-repeat durations, orchestration, IMSLP editions, and exact recording chapters — without ever fabricating uncertain facts.
3. **Database-Enforced Security:** Public read-only access for catalog data; strict RLS using server-managed `app_metadata.role` for admin writes and `(select auth.uid())` scoping for user profiles, likes, programs, reflections, and score layers.
4. **API-First Consistency:** Every new entity (movements, recordings, chapters, score overlays, profiles, reflections) is exposed cleanly in `/api/v1` alongside the web UI.

---

## 7. Success Metrics

- **Catalog Depth & Accuracy:** % of major works with complete core metadata, accurate repeat-aware movement durations, and deep movement study notes.
- **Research Speed:** Time from landing on Opus Archive to finding a work's instrumentation, duration, IMSLP edition, and exact movement recording start (< 15 seconds).
- **Musician Activation & Retention:** % of signed-up musicians completing onboarding, liking repertoire/movements, building recital programs, or contributing timestamped reflections and score layers.
- **API & Reader Adoption:** External standalone score readers and companion apps reliably syncing against `/api/v1/scores/*` and `/api/v1/me/*`.
