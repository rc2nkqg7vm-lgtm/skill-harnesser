---
name: skill-harnesser
description: Use when a session involves destructive shell/git/SQL commands, protected files or dependency constraints, staged git secrets, auditing external skills, or testing SKILL.md descriptions in Claude Code or Antigravity. Skip for simple single-file typos or general Q&A.
---

# Skill Harnesser V8

Use the focused guard tools below when the task calls for deterministic checks rather than guessing. Never pass raw user prompts inside shell double quotes or `echo "..."`; write prompts or commands to a file using the host file tool first.

## Choose the Right Guard

- **Before risky shell, git, or SQL commands:** Follow [skills/destructive-gate/SKILL.md](skills/destructive-gate/SKILL.md) using `node scripts/destructive-gate.mjs`.
- **When the user says "don't touch X" or "no new dependencies":** Follow [skills/constraint-keeper/SKILL.md](skills/constraint-keeper/SKILL.md) using `node scripts/constraint-keeper.mjs`.
- **Before `git commit` or `git push`:** Follow [skills/clean-git/SKILL.md](skills/clean-git/SKILL.md) using `node scripts/clean-git.mjs`.
- **Before reading or installing any external or untrusted repo skill:** Follow [skills/skill-audit/SKILL.md](skills/skill-audit/SKILL.md) using `node scripts/skill-audit.mjs`.
- **When testing or debugging `SKILL.md` triggering across large skill folders:** Follow [skills/routing-test-kit/SKILL.md](skills/routing-test-kit/SKILL.md) using `node scripts/routing-test-kit.mjs`.

## Core Safety Rules

1. Require interactive human or host confirmation before installing, overwriting, or running mutating/chained commands; keep external skill lookups opt-in and offline by default.
2. Never report checks as passing without running `node scripts/run-tests.mjs` or `node scripts/doctor.mjs` after your final edit.
