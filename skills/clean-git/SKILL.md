---
name: clean-git
description: Use when staging changes, auditing diffs before commit or push, removing hardcoded secrets, or checking database URIs like postgres://, postgresql://, and redis://.
---

# Clean Git Guard

Scans **only added (`+`) lines** of staged diffs for API keys, tokens, PEM private keys, and credentials embedded inside URIs (including short passwords and raw `@` characters), so commits removing leaked secrets pass cleanly. Hiding `CLAUDE.md`/`AGENTS.md` and stripping `Co-Authored-By:` trailers remain opt-in for teams.

## Steps

1. Stage your intended changes normally.
2. Run the added-line secret audit:
   ```bash
   node scripts/clean-git.mjs --cwd .
   ```
3. Only if your repository policy specifically excludes AI instructions or trailers locally, pass opt-in flags:
   ```bash
   node scripts/clean-git.mjs --cwd . --hide-agent-docs --strip-ai-trailers --apply-exclude
   ```
4. If exit code is `2`, unstage or scrub the flagged secret line before committing.
