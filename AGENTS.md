# AGENTS.md — Opus Archive Engineering & Agent Handbook

> Single source of truth for **Claude Code**, **Codex**, **Antigravity**, and any coding agent working on **Opus Archive**.
> Before changing an area of the code, read what [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) says about it.
> Production URL: `https://opus-archive.mykolaliubenko.workers.dev`
> GitHub: `https://github.com/liubenko/opus-archive`

---

## 1. Critical Safety Guardrails (Read First)

### Supabase Project Lock
- **Target Project ONLY:** `composers` (`project_id: "iyfzoobqtegrrvexcqkk"`, URL `https://iyfzoobqtegrrvexcqkk.supabase.co`).
- **NEVER touch** `vere-music-hub` (`qcfbchhqiaiqfvcawwjd`) or `liubenko's Project` (`udbxudokxlffozvpzdyp`). Double-check `project_id` on every single Supabase tool call.

### There Is No Test Database
Local dev, previews and worktrees all talk to the **production** database. While trying something out:
- Never save, edit or delete real records (bar maps, bar timings, score layers, recordings, catalog entries). Block or mock write requests in the browser, or stop before Save and say what you could not test.
- `scripts/sync-*`, `scripts/enrich-*`, `scripts/hygiene-*` and `scripts/seed-*` write to production. Ask first, every time. `scripts/dry-run-*` only reads.

### Approval Gate for Deploys & Database Migrations
- **Autonomous (no approval needed):** reading code, editing files, running `npm run check` and its parts, `npm run dev`, `npm run dev:vinext`, `npm run build:vinext`, and read-only `SELECT` queries against `iyfzoobqtegrrvexcqkk`.
- **Ask the user BEFORE running:**
  1. Any Supabase DDL migration (`apply_migration`) or mutating SQL (`INSERT`/`UPDATE`/`DELETE`) on production.
  2. Any production deployment (`npm run deploy:vinext`).
  3. Merging a pull request, or any `git push` to `main` (work goes through pull requests, see Section 2).
- An approval covers that one action, that one time. `.codex/rules/opus.rules` makes Codex stop at the same gates.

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

## 2. Parallel-Agent Git Workflow (Claude Code + Codex + Antigravity)

When multiple agents work on this repo in parallel:
1. **Use a dedicated feature branch or `git worktree` per task** (e.g., `polish/player-ui`, `feat/work-page-layout`, `fix/imslp-preview`) so agents never overwrite each other's uncommitted edits.
   ```bash
   git fetch origin
   git worktree add ../opus-polish -b polish/player-ui --no-track origin/main
   cp .env.local ../opus-polish/ && cd ../opus-polish && npm ci
   ```
   Worktrees made by the ChatGPT app get `.env.local` (`.worktreeinclude`) and their packages (`.codex/environments/environment.toml`) by themselves.
2. **One agent per file.** Before starting, look at the open pull requests and `git worktree list`. Only one task at a time may touch `ScorePdfPreviewModal.tsx`, `ScorePdfBarMap.tsx`, `WorkImslpEditions.tsx`, `AdminPanel.tsx`, `globals.css` or `package-lock.json`: nearly everything meets there. Leave files you did not change alone, including untracked ones.
3. **Every change goes through a pull request.** `checks.yml` runs the types, the tests and the build on it. Say in the description what changed, how it was checked and what was not. Another agent than the author reviews it; the user decides on the merge.
4. **Never force-push** and never rewrite shared commits.
5. **Only deploy to Cloudflare from `main` after merging** (and only after explicit user confirmation), so parallel branches don't race or overwrite each other on the live Worker. One agent deploys at a time, and it looks at the live site afterwards. Database migrations are applied by one agent at a time too.
6. Keep `ROADMAP.md` updated when completing a phase or milestone, and `docs/ARCHITECTURE.md` when behaviour it describes changes.

### A task for an agent
Give each agent one small task with: the goal as the user would notice it, the files it may touch, what must not change, and how to check it. Larger work is split in [docs/AGENT_IMPLEMENTATION_PLAN.md](./docs/AGENT_IMPLEMENTATION_PLAN.md).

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

### Design skills workflow (so the UI doesn't look AI-generated)

Four design skills are installed globally (`~/.agents/skills/`, symlinked into `~/.claude/skills/`). Before writing UI code, read each relevant `SKILL.md` in full. Each skill has one job:

- **ui-ux-pro-max** chooses a design system (style, palette, type pairing). Use it only where no system exists. Opus Archive already has one: the Dark Concert Hall / Light Editorial theme above, its gold, parchment and canvas colours, and its serif + mono type. Keep those tokens and fonts. Consult this skill for UX rules and accessibility checks, never to replace the brand.
- **impeccable** designs and builds every screen and component. Follow it on hierarchy, layout, typography, spacing and UX copy.
- **animate-expo** covers motion, gestures, sheets, transitions and haptics, but it targets React Native/Expo. This repo is a Next.js website, so apply its principles only. Only animate where the motion has a purpose, keep it off frequent actions, and always support reduced motion. Implement motion with plain CSS transitions/`@keyframes` in `globals.css`, per the invariant above.
- **no-ai-design-slop** is the final check. Before calling any screen done, audit it against this skill and remove what it flags.

Rules:
- Use one design system for the whole app. Add no one-off colours, sizes or fonts.
- Use real content and realistic data. No lorem ipsum, no placeholder stats, and no invented metrics or testimonials.
- When skills disagree, the existing brand wins, then impeccable.

---

## 4. Build, Type-Check & Deploy Commands

```bash
# Types, tests and build, the same as on a pull request (always run before asking to merge or deploy)
npm run check

# One at a time
npx tsc --noEmit
npm test             # src/**/*.test.ts, plain logic, no browser or database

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
- Never add `!/_next/static/*` back to `runWorkerFirst` in `cloudflare.config.ts` (`vinext init` writes it by default). Those paths then skip the Worker, and a file that isn't there yet seconds after a deploy gets a 404 browsers keep for a year.
- ESLint is not set up. Don't add it, or reformat files, as part of another task.
- `curl` works for live smoke tests (Python's default `urllib` user-agent is blocked by Cloudflare WAF).

---

## 5. Reference Docs

- [PRODUCT.md](./PRODUCT.md) — Product vision, user personas, and feature specs.
- [ROADMAP.md](./ROADMAP.md) — Completed phases (0.5–21) and upcoming **Phase 22 (UI/UX Polish Pass)**.
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Codebase map, key components, API routes, and Supabase schema overview.
- [docs/AGENT_IMPLEMENTATION_PLAN.md](./docs/AGENT_IMPLEMENTATION_PLAN.md) — Milestones ready for an agent to pick up.

---

## Code Review Rules

Report what would break for a user or put data at risk. Leave out style and naming.
- **Data:** any write to production the change doesn't mention; a new table without `GRANT`s and RLS; a service-role key or private data in code that reaches the browser.
- **Player and scores:** the YouTube frame hidden while playing; note recognition available without the admin beta toggle; saved marks, bar maps or photo layers that can be lost, or stored pages older code can't read.
- **Interface:** colours or fonts outside the theme, motion without a reduced-motion fallback, or a visible gender label.
- **Logic without a test:** changed rules in `src/lib/` that a small test could cover.
