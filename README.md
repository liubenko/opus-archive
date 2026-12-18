# Opus Archive — Classical Music Database & Living Concert Hall

> Live: **https://opus-archive.mykolaliubenko.workers.dev**

Opus Archive is an interactive classical music catalog, musician practice studio, orchestral excerpts lab, IMSLP score overlay backbone, and social listening platform built with **Next.js 15 (App Router)**, **React 19**, **Tailwind CSS 4**, **Supabase (PostgreSQL + Auth + RLS)**, and **Cloudflare Workers** (`@vinext/cloudflare` + Workers AI).

---

## Key Features (v4)
- **Catalog & Discovery (`/`, `/composers/[slug]`, `/works`, `/works/[slug]`, `/explore`, `/calendar`):** 320+ composers, 20,000+ works, fuzzy/opus `⌘K` search, natural repertoire search, Influence Graph, Opera Companion, and Birthdays & Anniversaries Calendar.
- **Living Concert Hall (`SitePlayerDock` + `WorkListeningPanel` + `MovementDeepStudyDrawer`):** Persistent site-wide docked player with 3-tier timeline (**Movements → Sections → Rehearsal Letters**), YouTube chapter/artist auto-fill, per-movement provenance & deep musicological study, and organic avatar-to-comic-bubble timestamped community reflections.
- **IMSLP Score Overlay Backbone (`WorkImslpEditions` + `ScorePdfPreviewModal`):** Local browser PDF vault (zero copyright uploads), SHA-256 + dHash edition fingerprinting, shared bowing/fingering/slur/stamp overlay layers, and score-synced Auto-Turn rehearsal following.
- **Orchestral Excerpts Lab & Music Dictionary (`/excerpts`, `/dictionary`):** Interactive MusicXML rendering (OSMD), gesture annotation tools, Pro Metronome, and hoverable terminology popups.
- **My Studio (`/studio`, `/musicians/[handle]`, `/programs/[slug]`):** Musician profiles, Repertoire & Practice Timer, Recital Program Builder with Program Co-Pilot, Score Layers, and My Reflections.
- **World Stage (`/stage`):** Interactive MapLibre GL atlas of 100+ iconic concert halls, orchestras, soloists, and tour calendars.

---

## Local Development

1. Configure `.env.local` with the `composers` Supabase project (`iyfzoobqtegrrvexcqkk`):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://iyfzoobqtegrrvexcqkk.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
   ```
2. Install dependencies and start dev server:
   ```bash
   npm install
   npm run dev          # Next.js dev server (http://localhost:3000)
   # or
   npm run dev:vinext   # Vite / Vinext dev server (http://localhost:3001)
   ```
3. Check & deploy:
   ```bash
   npm run check        # types, tests and build
   npm run deploy:vinext
   ```

---

## Documentation
- [PRODUCT.md](./PRODUCT.md) — Product vision and specifications
- [ROADMAP.md](./ROADMAP.md) — Completed phases (0.5–21) and upcoming Phase 22 UI/UX Polish
- [AGENTS.md](./AGENTS.md) — Agent safety rules, Supabase guardrails, and parallel git workflow
- [CLAUDE.md](./CLAUDE.md) — Claude Code entrypoint
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Codebase, API, and database schema map
