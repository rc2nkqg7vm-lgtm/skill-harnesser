---
name: craft-mastery
description: Use when building user-facing websites, dashboards, SaaS UIs, backend APIs, or CBSE/school project deliverables where visual polish, anti-slop craft, or external design libraries help.
---

# Craft Mastery

Provides positive visual/backend engineering recipes and searches the curated 6-pillar external reference catalog ([craft-catalog.md](../../references/craft-catalog.md) and [craft-catalog.json](../../data/craft-catalog.json)) covering Taste, UI, Motion, Texture, Worlds, and CBSE/School Projects. Skips trivial single-token edits like fixing button typos.

## Steps

1. Write the task summary cleanly with the host file tool (zero shell double quotes), then run:
   ```bash
   node scripts/craft-mastery.mjs --demand-file /tmp/demand.txt
   ```
2. Check `installedLocally` on returned craft items; for any external reference you want to use, inspect it first with `node scripts/skill-audit.mjs --vet <owner/repo>` instead of assuming it is pre-installed.
3. Pass `--no-taste` only if the user explicitly requests unstyled bare output.
