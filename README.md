# Skill Harnesser V8

Zero-dependency security guards, skill supply-chain auditor, anti-slop craft & media guidance, model prompt adapters, multi-wave topological planner, and typo-tolerant routing tools for **Claude Code**, **Antigravity IDE/CLI**, and compatible POSIX/PowerShell agents (`Node >= 20`).

## Verification

```bash
npm run doctor
npm test
npm run bench
```

## Security & Architecture Highlights (V8)

1. **[destructive-gate](skills/destructive-gate/SKILL.md)** ([scripts/destructive-gate.mjs](scripts/destructive-gate.mjs)): Fail-closed pre-command hook (`--hook claude-code` or `--command-file`). Auto-allows single read-only commands; requires confirmation for `npm test`, chained shells, SQL drops, `rm -rf`, `--force`, and `--force-with-lease`.
2. **[constraint-keeper](skills/constraint-keeper/SKILL.md)** ([scripts/constraint-keeper.mjs](scripts/constraint-keeper.mjs)): Captures verbatim `"don't touch / without adding"` constraints from `--demand-file` and verifies all committed, staged, unstaged, and untracked changes since `baseSha`.
3. **[clean-git](skills/clean-git/SKILL.md)** ([scripts/clean-git.mjs](scripts/clean-git.mjs)): Scans added (`+`) diff lines only for keys, PEM blocks, and DB/service URIs (`postgres://`, `postgresql://`, `redis://:pw@`), keeping AI doc exclusions and trailer checks opt-in.
4. **[skill-audit](skills/skill-audit/SKILL.md)** ([scripts/skill-audit.mjs](scripts/skill-audit.mjs)): Host-scoped `GITHUB_TOKEN`, HTTPS-only, opt-in `--search` with query disclosure, fail-closed `> 32`-file / download checks, honest `"NO_PATTERN_MATCHED"` wording, and interactive approval guards (zero self-approval flags).
5. **[routing-test-kit](skills/routing-test-kit/SKILL.md)** ([scripts/routing-test-kit.mjs](scripts/routing-test-kit.mjs) & [scripts/neural-brain.mjs](scripts/neural-brain.mjs)): Multi-host discovery including `~/.claude/plugins/`, fuzzy typo/creative expansion (without `tbh -> idk`), strict `minScore` threshold returning `[]` on unrelated prompts (`100%` empty pass / `>= 90%` TP recall), and read-only neural advisory.
6. **[craft-mastery](skills/craft-mastery/SKILL.md)** ([scripts/craft-mastery.mjs](scripts/craft-mastery.mjs)): Anti-slop UI/API recipes + honest 6-pillar craft & CBSE/project external catalog (`data/craft-catalog.json`).
7. **[media-pipeline](skills/media-pipeline/SKILL.md)** ([scripts/media-pipeline.mjs](scripts/media-pipeline.mjs)): Context-aware `VPU`/`APU`/`AV Sync` specs (ignoring unrelated `"docker volume"` / `"visual studio"` phrases).
8. **[workstream-planner](skills/workstream-planner/SKILL.md)** ([scripts/workstream-planner.mjs](scripts/workstream-planner.mjs) & [scripts/model-profiles.mjs](scripts/model-profiles.mjs)): Topologically ordered subagent waves (`ws-databaseMigrations` before `ws-backendApi`), fd-safe repo smells, and per-model prompt compilers (`references/model-prompt-guides.md`).
