---
name: skill-audit
description: Use when linting local SKILL.md quality, reviewing untrusted repository skills, or manually inspecting a remote GitHub skill repository before installing.
---

# Skill Audit

Fail-closed supply-chain inspector and SDO quality linter. Remote GitHub fetches are strictly opt-in, `GITHUB_TOKEN` is sent only to `api.github.com` and `raw.githubusercontent.com`, plain `http://` is blocked, and any download failure or `> 32`-file repo aborts fail-closed. Static scans never guarantee safety (`NO_PATTERN_MATCHED` replaces `"SAFE"`); **explicit human approval** is always required before loading project skills or installing/overwriting any directory.

## Steps

1. Lint a local skill before use or sharing:
   ```bash
   node scripts/skill-audit.mjs --lint-file path/to/SKILL.md
   ```
2. Inspect an external GitHub skill offline-first without installing (`--allow-raw-url` required for non-GitHub `https://` URLs):
   ```bash
   node scripts/skill-audit.mjs --vet owner/repo@branch --path skills/target-skill
   ```
3. Show the pinned commit SHA, file inventory, and any script/review warnings to the user.
4. Install only from an interactive terminal session where the user answers the confirmation prompt (never automate `--install` from non-TTY agent runs or attempt to bypass overwrite checks):
   ```bash
   node scripts/skill-audit.mjs --install owner/repo@ref --path skills/target-skill
   ```
