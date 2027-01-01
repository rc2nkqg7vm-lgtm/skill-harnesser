# Skill Harnesser V7

Zero-dependency universal AI skill router, **V7 Residual Wide-and-Deep Neural Brain** (`40 -> 96 -> 64 + skip`), cognitive pre-mortem engine, visual/audio pipeline orchestrator (`VPU` / `APU`), and zero-AI-footprint clean-git guard (`Node >= 20`, zero external npm dependencies).

## Quick Verification

```bash
npm run doctor
npm test
```

## CLI Usage

```bash
node scripts/decide-harness.mjs --cwd "<workspace>" --model "auto" --remote --demand "<raw prompt>"
node scripts/decide-harness.mjs --doctor --json
node scripts/decide-harness.mjs --help
```

## Package Architecture

- [SKILL.md](SKILL.md): Compact agent entry instructions (`<450` words, SDO-verified).
- [scripts/decide-harness.mjs](scripts/decide-harness.mjs): 3-stage ensemble CLI router, `--doctor`, `--checkpoint` / `--reharness`, and per-user `--feedback auto --retrain`.
- [scripts/neural-brain.mjs](scripts/neural-brain.mjs) & [scripts/train-brain.mjs](scripts/train-brain.mjs): Residual 4-head neural network (`intentHead`, `topologyHead`, `gearHead`, `candidateHead`), 256-dim multi-field embeddings, and 2-hop synergy graph.
- [scripts/thinking-engine.mjs](scripts/thinking-engine.mjs) & [scripts/context-slicer.mjs](scripts/context-slicer.mjs): Protected negation invariants, stack-trace panic triage, reversibility doors, spec-clash detection, and progressive doc slicing.
- [scripts/anti-slop-guard.mjs](scripts/anti-slop-guard.mjs), [scripts/media-units.mjs](scripts/media-units.mjs), [scripts/git-hygiene-guard.mjs](scripts/git-hygiene-guard.mjs): Always-on UI/backend/security gates, VPU/APU AV-sync waves, and `.git/info/exclude` + secret diff protection.
- [scripts/model-profiles.mjs](scripts/model-profiles.mjs) & [scripts/runtime-adapter.mjs](scripts/runtime-adapter.mjs): Universal 2025–2027 model adapters and host detection (`antigravity`, `claude-code`, `cursor`, `codex`, `windsurf`, `opencode`, `gemini-cli`, `github-copilot`, `cline`).
- [scripts/fetch-remote-skill.mjs](scripts/fetch-remote-skill.mjs): GitHub search, SHA pinning, supply-chain security vetting, SDO auditing, README-to-skill synthesis, and isolated remote caching.
- [scripts/workstream-planner.mjs](scripts/workstream-planner.mjs) & [scripts/subagent-orchestrator.mjs](scripts/subagent-orchestrator.mjs): Monorepo complexity assessment, 3-wave dependency plans, and subagent dispatch packets.
- [references/](references/): Detailed taxonomy, harness compositions, craft catalog, model adaptation, and vendor prompting guides.
