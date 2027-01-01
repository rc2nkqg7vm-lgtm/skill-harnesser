# Model-Independent Core, Host Runtimes & Per-Model Optimization

`skill-harnesser` ships **one canonical universal core** with multi-app ecosystem adapters:
1. **Host Runtime Adapter (`scripts/runtime-adapter.mjs`):** `detectHostRuntime(env, cwd, opts)` detects the active AI coding host (`antigravity`, `claude-code`, `cursor`, `codex`, `opencode`, `windsurf`, `gemini-cli`, `github-copilot`, `cline`, `generic-cli`, or `chat-only`) from environment markers and workspace directories, exposing capabilities (`hasShell`, `hasSubagents`, `hasMarketplaceTool`, `nativeRuleFormat`). `parseCursorMdc()` natively parses Cursor `.mdc` frontmatter (`description`, `globs`, `alwaysApply`).
2. **Multi-App Discovery (`scripts/discover-skills.mjs`):** `collectLocalRoots()` discovers skills, rules, and agents across `.agents/`, `.gemini/`, `.claude/`, `.codex/`, `.cursor/rules/*.mdc`, `.windsurf/rules/`, and `.config/opencode/` with strict `workspace > global > plugin > builtin` precedence.
3. **Self-Optimizing Model Profile & Official Prompt Compiler (`scripts/model-profiles.mjs`):** `decide-harness.mjs --model "<name>"` infers capability traits (`compact`, `balanced`, `reasoning`) across 25+ current frontier, reasoning, and open-weight models AND runs `detectModelFamily()` + `compileModelPromptAdapter()` to format output per vendor prompting guide ([model-prompt-guides.md](model-prompt-guides.md): `anthropic-claude` XML, `openai-reasoning` zero-CoT, `openai-gpt`, `google-gemini` modular/multimodal, `deepseek-r1` user-turn invariants, `open-compact` checklists) wired into V7 `--retrain` isolated per-user neural weights.

## 1. Profile Adaptation Table

| Profile | Typical Internet Models | Budget (`Core / Rules / Agents`) | Execution Adaptation |
| :--- | :--- | :--- | :--- |
| **`compact`** | `*-mini` (non-o-series), `*-nano`, `*-lite`, `haiku`, `flash-lite`, `gemma`, `phi`, `1B-14B`, or `<= 32K` | `2 / 2 / 0` (`useSubagents: false`) | `sequential-checklist`: Rely on `--inspect` briefs, load **one** Core `SKILL.md` per phase, execute literal numbered steps, never dispatch subagents. |
| **`balanced`** | `claude-sonnet-4.6`, `gpt-5`, `gpt-4.1`, `gemini-3-flash`, `deepseek-v3`, `grok-4`, `kimi-k2`, `glm-4.5`, unknown models | `3 / 3 / 2` | `progressive-disclosure`: Inspect top hits first, load active-branch `references/` only, use subagents only for 5+ candidate recon or independent checks. |
| **`reasoning`** | `o1`/`o3`/`o4-mini`, `gpt-5-pro`/`thinking`, `deepseek-r1`/`reasoner`, `claude-opus-4.6`, `gemini-3-pro`, `hydrogen`, `qwen3-235b`, `405B+` | `4 / 4 / 4` | `parallel-premortem-staged`: Run counterfactual pre-mortem, load full Core + companion rules, dispatch parallel specialist agents for review/verification. |

## 2. Host Runtime & Tool-Availability Fallbacks

| Host / Missing Capability | Portable Fallback |
| :--- | :--- |
| **Cursor / Windsurf / Claude / Codex / OpenCode** | Automatically adapts rule parsing (`.mdc` vs `.md`), respects `hasSubagents` / `hasMarketplaceTool`, and clamps parallel fan-out cleanly. |
| **No `search_marketplace` / `finding-google-skills`** | Rely on `fetch-remote-skill.mjs --search` / `--vet` (GitHub REST API) or web search if available. |
| **No subagents (`--no-subagents`, Codex restricted, or `chat-only`)** | `decide-harness.mjs` downgrades `PARALLEL_SUBAGENTS` to `SOLO_SEQUENTIAL` and runs Phase 4-6 inline with `maxCore <= 3`. |
| **No shell / file tools (`chat-only`)** | Apply Phase 1 (4-Mode Intent + 6 Axes + Pre-Mortem) conceptually over skills visible in the prompt, and state any local/GitHub discovery gap clearly. |
