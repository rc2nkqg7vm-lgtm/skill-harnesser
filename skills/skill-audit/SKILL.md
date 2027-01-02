---
name: skill-audit
description: Use when linting local SKILL.md quality, reviewing untrusted repository skills, opting into GitHub skill search, or inspecting a remote repository before installing.
---

# Skill Audit

Fail-closed supply-chain inspector and SDO quality linter. Remote searches (`--search`) and fetches (`--vet`) are strictly opt-in, display outbound query terms, scope `GITHUB_TOKEN` solely to `api.github.com` and `raw.githubusercontent.com`, block plain `http://`, abort fail-closed on download failure or `> 32`-file repos, never return `"SAFE"`, and require **explicit human confirmation** before trusting project skills or installing/overwriting directories.

## Steps

1. Lint a local skill before use or sharing:
   ```bash
   node scripts/skill-audit.mjs --lint-file path/to/SKILL.md
   ```
2. Optionally search GitHub (`>= 200` stars default) after confirming query words cleanly:
   ```bash
   node scripts/skill-audit.mjs --search "react animation"
   ```
3. Inspect a repository offline-first before installing (`--allow-raw-url` required for external `https://` URLs):
   ```bash
   node scripts/skill-audit.mjs --vet owner/repo@ref --path skills/target-skill
   ```
4. Install only from an interactive terminal where the user approves the pinned SHA, file inventory, and any overwrite diff:
   ```bash
   node scripts/skill-audit.mjs --install owner/repo@ref --path skills/target-skill
   ```
