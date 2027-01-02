---
name: routing-test-kit
description: Use when testing whether SKILL.md descriptions false-trigger on unrelated prompts or searching across 100+ installed Claude Code and Antigravity plugins/skills.
---

# Routing Test Kit

Deterministic lexical skill lookup and regression evaluator across `~/.gemini/config/plugins`, `~/.claude/plugins`, and global skill folders. Repo-local workspace skills are flagged `untrustedProjectSkill: true` (`requiresApproval: true`) so project skills never auto-load silently. Enforces a strict `minScore` threshold so simple typos or general questions return `[]` cleanly.

## Steps

1. Write test prompts cleanly via the host file tool (never via shell double quotes), then inspect matches:
   ```bash
   node scripts/routing-test-kit.mjs --demand-file /tmp/demand.txt --cwd .
   ```
2. Run a labeled prompt test kit (`null` for prompts that must match nothing; skill name for expected Top-1 match) and verify `100%` empty pass rate and `>= 90%` recall:
   ```bash
   node scripts/routing-test-kit.mjs --suite path/to/cases.json --cwd .
   ```
