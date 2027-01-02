---
name: skill-harnesser
description: Use when handling destructive commands, file/dependency constraints, staged git diffs, external skills, vague creative websites, AV media, multi-wave planning, or SKILL.md routing in Claude Code or Antigravity. Skip for simple single-file typos or general Q&A.
---

# Skill Harnesser (`v7.01.020127`)

Unified entry point (`node scripts/skill-harnesser.mjs`) connecting modular security guards, craft/media specs, multi-wave planning, model adapters, and typo-tolerant routing. Always write prompts or commands via the host file tool (`--demand-file` / `--command-file`) — never inside shell double quotes or `echo "..."`.

## Unified Run

```bash
node scripts/skill-harnesser.mjs --demand-file /tmp/demand.txt --cwd . --model auto
```

## Focused Tools

- **Command Safety:** [skills/destructive-gate/SKILL.md](skills/destructive-gate/SKILL.md) (`node scripts/destructive-gate.mjs`)
- **Constraint Checking:** [skills/constraint-keeper/SKILL.md](skills/constraint-keeper/SKILL.md) (`node scripts/constraint-keeper.mjs`)
- **Staged Diff Secrets:** [skills/clean-git/SKILL.md](skills/clean-git/SKILL.md) (`node scripts/clean-git.mjs`)
- **External Skill Audit & Search:** [skills/skill-audit/SKILL.md](skills/skill-audit/SKILL.md) (`node scripts/skill-audit.mjs`)
- **Typo Routing & Regression Kit:** [skills/routing-test-kit/SKILL.md](skills/routing-test-kit/SKILL.md) (`node scripts/routing-test-kit.mjs`)
- **UI/API Anti-Slop & Craft Catalog:** [skills/craft-mastery/SKILL.md](skills/craft-mastery/SKILL.md) (`node scripts/craft-mastery.mjs`)
- **Audio/Video Sync Specs:** [skills/media-pipeline/SKILL.md](skills/media-pipeline/SKILL.md) (`node scripts/media-pipeline.mjs`)
- **Multi-Wave Subagents & Model Prompts:** [skills/workstream-planner/SKILL.md](skills/workstream-planner/SKILL.md) (`node scripts/workstream-planner.mjs`)
- **Guarded User Calibration:** [skills/self-training/SKILL.md](skills/self-training/SKILL.md) (`node scripts/self-trainer.mjs`)

## Core Rules

1. Require human or host confirmation before installing, overwriting, searching GitHub externally, or running mutating/chained commands.
2. Run `node scripts/run-tests.mjs` and `node scripts/doctor.mjs` after final edits before reporting done.
