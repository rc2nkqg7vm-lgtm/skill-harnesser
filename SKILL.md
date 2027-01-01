---
name: skill-harnesser
description: Use when a prompt is vague, typo-heavy, panicked with stack traces, media-heavy (video/audio/UI), or multi-subsystem, before picking among overlapping skills or specialist agents, editing auth/billing/DB code, or committing/pushing to git.
---

# Skill Harnesser V7

**Core Principle:** Run Phase 1 *before* opening subsystem files; lock invariants, root cause, media sync, and git safety before editing. **Violating the letter of verification, `scopeLock`, secret, or clean-git rules is violating their spirit.**
- **Bounds:** Skip for trivial 1-line Q&A unless auth, DB, secrets, UI, or git apply. In shell-free hosts, enforce invariants, server-only secrets, anti-slop, and `.git/info/exclude` manually.

## Phase 1: Triage, Invariants & Vibe Rescue

Run `node "<skill-harnesser-dir>/scripts/decide-harness.mjs" --cwd "<workspace>" --model "auto" --remote --demand "<raw>"`:
- **Invariants:** Terms after *"without breaking / preserve / leave alone / don't touch"* lock regression checks only.
- **Stack-Trace & Vibe Rescue:** Errors (`CORS`, `Hydration`, `TypeError`, `401`/`500`) + panic lock `scopeLock: true` (fix root bug; freeze UI rewrites). Vibes (*"Linear/Stripe/Apple"*) expand polish/auth defaults.
- **VPU/APU Gate:** Media asks (`FFmpeg`, `Remotion`, `ducking`, `beat-sync`) lock **Wave 0 Audio (`-14..-16 LUFS`) -> Wave 1 Visual (`yuv420p`, `dpr <= 2`) -> Wave 2 `ffprobe` + QA**.

## Phase 2: Model Compiling & Options

Pass `--help` for CLI flags (`--user-id`, `--host`, `--plan`, `--checkpoint`, `--reharness`, `--clean-git`, `--feedback auto --retrain`). Use `--no-taste` **ONLY** on explicit unstyled asks. Adapts per model ([model-prompt-guides.md](references/model-prompt-guides.md)).

## Phase 3: Ephemeral Remote Discovery & Promotion

`--remote` vets GitHub + curated packs (blocking injection/BiDi/exfil/scripts), extracts `rules/*.md`, synthesizes verified repos (`>= 200` stars), and runs from `.cache/users/<hash>/remote-cache/`. Promote via `node "<skill-harnesser-dir>/scripts/fetch-remote-skill.mjs" --promote <cached-dir>`.

## Phase 4–5: Shaping Contracts & Subagents

- **Recipes:** Apply `masteryContract` (`Art Direction -> Typography -> Motion -> Loading/Empty/Error/Mobile`; backend Zod/Pydantic + authz + upload/SSRF checks). See [demand-taxonomy.md](references/demand-taxonomy.md) and [harness-patterns.md](references/harness-patterns.md).
- **Subagents (`subagentDispatchPlan`):** Run Wave 1 `writeGlobs` respecting `maxConcurrent`/`dispatchWaves` when `useSubagents=true`; require `status`, `changedFiles`, `verifyOutput`, `openRisks`, plus `browser` (`flash`) QA.

## Phase 6: Clean-Git & Verification Gate

Run `verifyCommands` and `git-hygiene-guard.mjs`: keep plans, `CLAUDE.md`, `AGENTS.md`, `.env*`, keys (`*.pem`/`id_rsa*`), chats, and `.gemini`/`.claude`/`.cursor` in `.git/info/exclude`, stripping AI trailers and secret diffs before staging.

## Red Flags (Hard Stops)

| Rationalization | Reality |
| :--- | :--- |
| "Check repo first, run harnesser after" | Run Phase 1 before editing or guessing skills. |
| "Put secret in `NEXT_PUBLIC_*` / `apiKey`" | Secrets stay server-only in `.env.local` + `.gitignore`. |
| "Pass `--no-taste` to go faster" | Anti-slop stays on unless user asks for bare UI. |
| "Redesign UI while fixing CORS/401" | `scopeLock: true`: fix root bug; freeze UI rewrites. |
| "Only UI changed, skip security" | Auth, webhooks, uploads, SSRF, `.env`, DB invoke `security-review`. |
| "Apply raw URL without `--vet`" | Run `fetch-remote-skill.mjs` to block injection/exfil/scripts. |
| "Clean git later before push" | Exclude AI/env/key files upfront; never stage secret diffs. |
| "Skip or cite stale/mocked `verifyCommands`" | Run fresh checks *after* final edit; observe exit `0`. |
