# Proven Multi-Skill Harness Patterns

Consult this reference during **Phase 5 (Topology & Sequenced Execution)** when composing multi-stage pipelines across skills, conditional rules, and specialist agents.

## 1. Parallel Subagent Recon Prompt (Phase 4)

When `discover-skills.mjs` surfaces **5+ strong candidates**, keep the main context clean by dispatching one `research` subagent to read and summarize them:

> Read these candidate `SKILL.md` paths (and list relevant `references/*.md` files inside each). Return for each: (1) exact scope & triggers, (2) hard rules/gates, (3) overlap with any sibling candidate, and (4) whether it fits the detected workspace stack. Do not edit files.

## 2. Standard Composition Blueprints

### A. Flaky / Multi-Layer Production Bug
- **Phase 1 (Frame):** `systematic-debugging` (boundary tracing) + `diagnosing-bugs` (flake amplification loop)
- **Phase 2 (Execute):** Stack runtime skill (e.g., `workers-development` + `workers-best-practices`, or `fastapi-patterns`) + `tdd` (failing regression test first) + conditional rules (e.g., `cloudflare/rules/workers.md`)
- **Phase 3 (Verify):** `security-review` (if auth/session leak) + `verification-before-completion`

### B. Ambiguous Feature / Greenfield Build
- **Phase 1 (Frame):** `brainstorming` (or inform user to invoke `/grill-with-docs` / `/wayfinder` if multi-session) -> `writing-plans`
- **Phase 2 (Execute):** `tdd` + stack pattern skills (e.g., `react-patterns`, `postgres-patterns`, `api-design`)
- **Phase 3 (Verify):** Specialist reviewer agents (`react-reviewer`, `typescript-reviewer`, `database-reviewer`) + `code-review` + `verification-before-completion`

### C. Legacy Migration & Query/Perf Optimization
- **Phase 1 (Frame):** `brainstorming` (or `brownfield-retrospective` / `codebase-onboarding`) + `change-impact`
- **Phase 2 (Execute):** `diagnosing-bugs` (baseline latency loop) + DB/migration skills (`postgres-patterns`, `database-migrations`, `accidental-data-loss-prevention`) + stack patterns
- **Phase 3 (Verify):** `security-review` + `production-audit` + `verification-before-completion`

### D. Pre-Launch Security & Production Hardening
- **Phase 1 (Frame):** `security-review` (app layer) + `web-perimeter-owasp-2025-audit` (edge/CDN headers & cache poisoning)
- **Phase 2 (Execute):** `tdd` for security regression tests + stack security rules (`ecc/rules/*-security.md`)
- **Phase 3 (Verify):** `production-audit` + `security-reviewer` agent + `verification-before-completion`

### E. Uncovered Domain & Creative Online Adoption (Phase 3)
1. For `WEAK`/`GAP` facets **and** `PROACTIVE_CRAFT_ELEVATION` creative prompts (`"make website cool"`, `"3d interactive portfolio"`, `"awesome dashboard"`), `decide-harness.mjs --remote` automatically runs cached parallel GitHub lookup + SHA-pinned vetting for high-craft libraries (`animejs`, `gsap`, `threejs`, `echarts`, `phaser`, `opentelemetry`).
2. Query `search_marketplace` (or `finding-google-skills` for GCP), or run `fetch-remote-skill.mjs --search "<domain>"` directly if needed.
3. Vet candidates with `node "<skill-harnesser-dir>/scripts/fetch-remote-skill.mjs" --vet "<owner/repo>"` (pins exact commit SHA, scores quality 0–100, and scans for shell/credential/exfiltration threats).
4. Stage clean skills (`--stage`) into `.staged/` for review. Surface `<plugin-card catalog-id="<id>"></plugin-card>` for marketplace plugins, and obtain user confirmation before `--install <staged-dir> --yes` (which writes `.provenance.json`).

## 3. Big & Complex Project Orchestration (`DEEP_ORCHESTRATED`, V7)

When `assessProjectComplexity()` detects `>= 3` active subsystem clusters, explicit scale signals (`monorepo`, `multi-tenant`, `microservices`, `zero-downtime`, `event-driven`), or a `monorepo` workspace (`apps/*`, `packages/*`, `services/*`), `decide-harness.mjs` automatically enters **`DEEP_ORCHESTRATED`** via `scripts/workstream-planner.mjs`:

1. **Wave 0 (`wave-0` — Sequential Gate):** Assigns an architecture/planning lead (`writing-plans`, `architecture-decision-records`, `codebase-design`, `codebase-onboarding`, `change-impact`) + `code-architect` agent to lock schemas, API contracts, and baseline `verifyCommands` before any feature code changes.
2. **Wave 1 (`wave-1` — Scoped Subsystem Workstreams):** Partitions all matched skills (including `conditional` domain leads that wouldn't fit a flat 4-skill `Core` cap), rules, specialist agents, and matching monorepo package paths (`scopeContract`) into disjoint streams (`debuggingRace`, `databaseMigrations`, `backendApi`, `frontendUi`, `infraDeploy`, `architectureRefactor`).
   - **Dependency ordering:** `backendApi` automatically depends on `ws-databaseMigrations` and `ws-debuggingRace`; independent streams (`frontendUi`, `infraDeploy`) mark `parallelizable: true` when `useSubagents=true`.
   - **`compact` model safety:** When `useSubagents=false` (e.g., `gpt-4o-mini`, `haiku`, `context <= 32K`), `parallelizable` is forced `false` so Wave 1 executes strictly **one workstream slice at a time**.
3. **Wave 2 (`wave-2` — Integration, Security & E2E Gate):** Depends on all Wave 1 streams; binds `security-review`, `e2e-testing`/`production-audit`, `verification-before-completion`, specialist reviewers, and all repo `verifyCommands`.
4. **Anti-Drift Checkpoints:** Pass `--checkpoint` (stored out-of-tree in `.cache/checkpoints/<repo-hash>.json`, or `.cache/users/<user-hash>/checkpoints/` with `--user-id`) and `--complete-wave <wave-id|ws-id> [--status failed]` across turns to advance or freeze recovery cleanly without polluting `git status`.

### F. Visual & Audio Processing Units (`VPU / APU` via `scripts/media-units.mjs`)
- **APU:** Activates on voice/music/ducking/beat-sync asks (`audio-ducking`, `music-bed`, `beat-sync`, `ffmpeg-skill`) enforcing `-14 to -16 LUFS`, `-12..-18 dB` music ducking under narration, and `ffprobe` stream validation.
- **VPU:** Activates on Remotion/FFmpeg/motion/3D/shader/poster asks (`ffmpeg-skill`, `remotion-best-practices`, `camera-motion`, `colour-grade`, `threejs`, `glsl-studies`, `pixelcore`) enforcing `yuv420p`/`sRGB`, `dpr <= 2`, `prefers-reduced-motion`, and frame/screenshot QA.
- **AV Sync Gate:** When both VPU & APU fire, sequence **Wave 0 Audio Lock -> Wave 1 Visual Cuts -> Wave 2 Combined LUFS + Frame QA**.

### G. Subagent Contracts, Ephemeral Online Cache & Clean-Git Gate
- **Subagent Dispatch Compiler (`scripts/subagent-orchestrator.mjs`):** Assigns `writeGlobs` / `doNotTouch` ownership, `browser` (`flash`) UI checks, and the mandatory 4-field `REQUIRED` return contract (`status`, `changedFiles`, `verifyOutput`, `openRisks`).
- **Ephemeral Online Cache & Synthesis (`scripts/fetch-remote-skill.mjs`):** Extracts `rules/*.md` + `references/`, blocks prompt injection & BiDi Unicode spoofing, auto-synthesizes `SKILL.md` from verified `README.md` repos (`>= 200` stars), and runs immediately from `.cache/users/<hash>/remote-cache/` (promote permanently via `--promote <cached-dir>`).
- **Zero-AI-Footprint Clean-Git Shield (`scripts/git-hygiene-guard.mjs`):** Use `--clean-git` / Wave-2 audit to quarantine `implementation_plan.md`, `walkthrough.md`, `task.md`, chat logs, and `.gemini`/`.claude`/`.cursor`/`.agent` directories in local `.git/info/exclude` and scrub AI boilerplate comments/trailers before commit/push.
