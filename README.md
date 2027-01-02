# Skill Harnesser V8

Focused, zero-dependency safety guards and skill quality tools for coding agents (**Claude Code**, **Antigravity IDE/CLI**, and compatible POSIX/PowerShell agents).

Wait for deterministic rules where models fail silently — inspect actual commands before execution, verify diffs against user constraints from starting commit `HEAD`, scan only added diff lines for leaked keys/URIs, and require explicit human approval before trusting or installing third-party skills.

## Verification

```bash
npm run doctor
npm test
npm run bench
```

## Modular Skills & CLI Tools

1. **[destructive-gate](skills/destructive-gate/SKILL.md)** ([scripts/destructive-gate.mjs](scripts/destructive-gate.mjs)): Fail-closed pre-command hook (`--hook claude-code` or `--command-file`). Auto-allows strictly read-only single commands (`git status`, `git diff`, `git log`); blocks/confirms SQL drops, `rm -rf`, chained/nested shells, `npm test`, and `--force` / `--force-with-lease`.
2. **[constraint-keeper](skills/constraint-keeper/SKILL.md)** ([scripts/constraint-keeper.mjs](scripts/constraint-keeper.mjs)): Captures user `"don't touch / without adding"` constraints verbatim from `--demand-file`, records `baseSha` + untracked baseline, and verifies all committed, staged, unstaged, and untracked changes against them.
3. **[clean-git](skills/clean-git/SKILL.md)** ([scripts/clean-git.mjs](scripts/clean-git.mjs)): Scans added (`+`) lines of staged diffs for keys, PEM blocks, and database/service URIs (`postgres://`, `postgresql://`, `redis://:pw@`, including short and raw `@` passwords), with opt-in flags for hiding agent docs (`--hide-agent-docs`) and trailers (`--strip-ai-trailers`).
4. **[skill-audit](skills/skill-audit/SKILL.md)** ([scripts/skill-audit.mjs](scripts/skill-audit.mjs)): Offline supply-chain linter & fail-closed pinned-commit GitHub inspector. Scopes `GITHUB_TOKEN` strictly to GitHub hosts, rejects plain `http://`, never returns `"SAFE"` (`NO_PATTERN_MATCHED` / `MANUAL_REVIEW_REQUIRED` / `BLOCKED`), rejects self-approval flags, and refuses overwrites without human confirmation.
5. **[routing-test-kit](skills/routing-test-kit/SKILL.md)** ([scripts/routing-test-kit.mjs](scripts/routing-test-kit.mjs)): Held-out `SKILL.md` description test suite (`100%` empty on unrelated prompts, `>= 90%` Top-1 recall) + multi-host skill/plugin discovery (`~/.claude/plugins`, `~/.gemini/config/plugins`, and untrusted repo skill tagging).
