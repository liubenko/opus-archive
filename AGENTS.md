# AGENTS.md — Opus Archive Engineering & Agent Handbook

> Single source of truth for **Claude Code**, **Antigravity**, and any coding agent working on **Opus Archive**.
> Production URL: `https://opus-archive.mykolaliubenko.workers.dev`
> GitHub: `https://github.com/liubenko/opus-archive`

---

## 1. Critical Safety Guardrails (Read First)

### Supabase Project Lock
- **Target Project ONLY:** `composers` (`project_id: "iyfzoobqtegrrvexcqkk"`, URL `https://iyfzoobqtegrrvexcqkk.supabase.co`).
- **NEVER touch** `vere-music-hub` (`qcfbchhqiaiqfvcawwjd`) or `liubenko's Project` (`udbxudokxlffozvpzdyp`). Double-check `project_id` on every single Supabase tool call.

### Approval Gate for Deploys & Database Migrations
- **Autonomous (no approval needed):** reading code, editing files, running `npx tsc --noEmit`, `npm run lint`, `npm run dev`, `npm run dev:vinext`, `npm run build:vinext`, and read-only `SELECT` queries against `iyfzoobqtegrrvexcqkk`.
- **Ask the user BEFORE running:**
  1. Any Supabase DDL migration (`apply_migration`) or mutating SQL (`INSERT`/`UPDATE`/`DELETE`) on production.
  2. Any production deployment (`npm run deploy:vinext`).
  3. Any `git push` to `main` (prefer feature branches — see Section 2).

### Mandatory Supabase Postgres `GRANT` Rule
Every new table created via raw SQL migration **must** include explicit `GRANT` statements alongside RLS policies, or PostgREST returns `permission denied for table ...` before RLS evaluates:
```sql
GRANT SELECT ON public.<table_name> TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.<table_name> TO authenticated;
GRANT ALL ON public.<table_name> TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
```
Also always wrap `auth.uid()` and `auth.jwt()` in `(SELECT ...)` inside RLS policies for Postgres initPlan performance, and verify admin role via `(((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')`.

### Secrets & Hygiene
- Never commit `.env.local`, `.cloudflare/`, or service-role keys.
- Never bypass access controls, CAPTCHAs, or auth checks.

---

## 2. Parallel-Agent Git Workflow (Claude Code + Antigravity)

When multiple agents work on this repo in parallel:
1. **Use a dedicated feature branch or `git worktree` per task** (e.g., `polish/player-ui`, `feat/work-page-layout`, `fix/imslp-preview`) so agents never overwrite each other's uncommitted edits.
   ```bash
   git fetch origin
   git worktree add ../opus-polish -b polish/player-ui origin/main
   ```
2. **Never force-push `main`** and never rewrite shared commits.
3. **Only deploy to Cloudflare from `main` after merging** (and only after explicit user confirmation), so parallel branches don't race or overwrite each other on the live Worker.
4. Keep `ROADMAP.md` updated when completing a phase or milestone.

---

## 3. Product & UX Invariants

Preserve these hard product decisions across all changes:
- **Design philosophy:** *"Maximalist functionality with clean and simple UI."* Keep default surfaces calm, scannable, and uncluttered; reveal power tools on demand (popovers, drawers, expandable panels).
- **Theme:** Dark Concert Hall default (`#12110f` / `#161411` canvas, `#d4af6a` warm gold accent, `#f3efe6` parchment ink) with full Light Editorial mode (`dark:` Tailwind variants everywhere).
- **No visible gender tags:** Never render visible `"Women Composers"` or `"Female Composer"` badges/pills/buttons in the UI. Keep `composers.gender` strictly search-only; visually group under *"Fresh Voices"* / rarely performed repertoire.
- **PDF Note Recognition (OMR) stays OFF by default:** In `ScorePdfPreviewModal.tsx`, keep note recognition gated behind the admin-only beta toggle (`opus_admin_pdf_omr_beta_v1`).
- **YouTube ToS compliance:** Keep the YouTube iframe visibly rendered while playing (`SitePlayerDock.tsx` corner mini-video popout); never hide it with `display: none` or `0x0` dimensions.
- **Timeline hierarchy in `SitePlayerDock.tsx`:** Movements (colored bands) → Sections (subtle row below) → Rehearsal letters/numbers (lowest row). Keep comments off the timeline by default — surface organically via animated avatar → comic speech bubble → minimize popups while playing.
- **No `tailwindcss-animate` plugin installed:** Use plain CSS transitions or `@keyframes` in `src/app/globals.css` (do not rely on `animate-in` / `fade-in` classes).

---

## 4. Build, Type-Check & Deploy Commands

```bash
# Type-check (always run before committing or asking to deploy)
npx tsc --noEmit

# Local dev (Next.js or Vinext/Vite)
npm run dev          # http://localhost:3000
npm run dev:vinext   # http://localhost:3001

# Production build check (local, does not deploy)
npm run build:vinext

# Production deploy to Cloudflare Workers (ASK USER FIRST)
npm run deploy:vinext
```

### Cloudflare Workers Notes
- Deployed via `@vinext/cloudflare` (`vinext-cloudflare deploy`), configured in `cloudflare.config.ts` and `vite.config.ts`.
- Bindings available in production: `env.AI` (Workers AI) and `env.ASSETS`.
- From Cloudflare datacenter IPs, YouTube strips `<title>`/`shortDescription` on watch pages; `/api/v1/recordings/inspect-youtube` intentionally combines YouTube `oEmbed` + `attributedDescriptionBodyText` + `chapterRenderer`.
- `curl` works for live smoke tests (Python's default `urllib` user-agent is blocked by Cloudflare WAF).

---

## 5. Reference Docs

- [PRODUCT.md](./PRODUCT.md) — Product vision, user personas, and feature specs.
- [ROADMAP.md](./ROADMAP.md) — Completed phases (0.5–21) and upcoming **Phase 22 (UI/UX Polish Pass)**.
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Codebase map, key components, API routes, and Supabase schema overview.
