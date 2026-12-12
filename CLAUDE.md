# CLAUDE.md — Claude Code Instructions for Opus Archive

@AGENTS.md
@docs/ARCHITECTURE.md
@ROADMAP.md

## Claude Code Session Checklist

1. **Before editing:** Run `git status` and check your branch. For any non-trivial task (especially when working in parallel with Antigravity), work on a dedicated feature branch or `git worktree` off `origin/main`.
2. **Database safety:** Only ever target Supabase project `composers` (`iyfzoobqtegrrvexcqkk`). **Never** touch `vere-music-hub` (`qcfbchhqiaiqfvcawwjd`).
3. **Approval gates:**
   - Run `npx tsc --noEmit`, `npm run lint`, and local dev freely.
   - **Always ask the user before** applying any Supabase migration / production SQL write, pushing to `main`, or running `npm run deploy:vinext`.
4. **Before finishing a task:**
   - Run `npx tsc --noEmit` and confirm zero errors.
   - Summarize modified files, what changed visually/functionally, and ask if the user wants to merge/deploy.
