# Demand Taxonomy & Skill Conflict Resolution

Consult this reference during **Phase 1 (Demand Diagnosis)** and **Phase 4 (Adversarial Curation)** when user intent is ambiguous or multiple local skill families overlap.

## 1. First-Principles Thinking, Human Translation & Six-Axis Demand Analysis

Humans rarely speak in clean skill keywords — they send typos (`"temproal"`, `"postrges"`, `"secrutiy"`), vague symptoms (`"acts weird"`, `"laggy"`, `"make it better"`), or half-formed thoughts when stuck.

**Human-First Translation Protocol & Execution Gears:**
1. **Decode Silently:** Correct genuine typos while protecting common developer English (`dark`, `script`, `parsing`, `form`, `file`) and technical terms (`neural`, `router`, `embeddings`, `weights`, `cursor`, `windsurf`) via `COMMON_DEV_ENGLISH` + consonant-skeleton guards. Never drop bug/crash/auth halves on mixed craft+bug prompts (`"make website cool AND fix random login crash"`).
2. **Route by Execution Gear (`actionablePlaybook.executionMode`) & Neural Policy:**
   - **`FAST_TRACK` (`DIRECT_EXECUTE` + low complexity/risk):** Skip verbose Harness Contract boilerplate; apply the 1-call extracted `checklistSteps`, `antiPatterns`, and repo `verifyCommands` directly to implement and verify the fix/feature.
   - **`CRAFT_OR_RISK` (`PROACTIVE_CRAFT_ELEVATION` / `CLARIFY_FIRST`):** Assemble highest-craft stack directly when creative & safe; on high fog, `margin < 0.20`, or auth/payment/DB risk, inject `security-review`/`systematic-debugging` gates and confirm options if unsafe.
   - **`DEEP_ORCHESTRATED` (Monorepo / `>= 3` domain clusters / Scale Signals):** Build a 3-wave `workstreamBlueprint` (`Wave 0 Framing & Baseline -> Wave 1 Disjoint Workstreams -> Wave 2 Security & E2E Gate`) so complex projects never get crushed into `FAST_TRACK` or truncated at 4 skills.
   - **`PLAN_ONLY` (`--plan` or `/plan`):** Present the full Harness Contract / Wave Blueprint and stop before modifying files.
   - **`REMOTE_GAP_FIRST`:** Reserved for true missing-domain gaps (not triggered by verification gates alone).

Before matching keywords, trace the **causal chain** to find the highest-leverage constraint:
- **Symptom vs. Cause:** 3+ failed workarounds (e.g., `setTimeout` retries) signal an **architectural/lifecycle bug**, not a tuning task.
- **Urgency vs. Fog:** High deadline pressure on an underspecified prompt signals **epistemic fog**, not permission to skip framing.
- **Proxy vs. Purpose-Built:** A generic local skill scoring `WEAK` (`12–21`) or `GAP` (`<12`) should be benchmarked against vetted GitHub skills via `decide-harness.mjs --remote`.

Diagnose the request across all six axes before committing to skills:

| Axis | Diagnostic Questions | Routing Signal |
| :--- | :--- | :--- |
| **1. True Goal & Deliverable** | Is this a bug fix, greenfield feature, legacy migration, refactor, security audit, research, or setup? | Sets the primary process spine. |
| **2. Epistemic Clarity vs. Fog** | Are constraints concrete enough to build now, or are key decisions unmade? | High fog -> `brainstorming` / `grilling` / `wayfinder` before implementation. |
| **3. Implicit Risk Surfaces** | What did the user leave unstated? (Auth/cookies -> security; schema DDL -> zero-downtime migration & data-loss prevention; UI -> a11y/design; prod -> audit + verify.) | Injects mandatory risk/audit facets into Phase 2 queries. |
| **4. Workspace & Stack Reality** | What did `--detect` find in the repo? Which platforms are foreign traps? | Auto-boosts active stack; passes foreign stacks to `--exclude`. |
| **5. Scale & Execution Topology** | Single-file fix, multi-subsystem build, or multi-session effort? | Sets Solo vs. Parallel Subagents vs. Staged Workflow (`writing-plans` / `implement-spec` / `run-workflow`). |
| **6. Capability Gaps** | Does local disk lack a key domain (e.g., new SDK, vendor API, specialized DB)? | Triggers Phase 3 remote discovery (`search_marketplace`, `finding-google-skills`, `skill-scout`). |

## 2. Competing Skill Resolution Matrix

Never load two competing skills for the same role without assigning non-overlapping boundaries:

| Role / Conflict | Pick This | Over / Split With | Rule |
| :--- | :--- | :--- | :--- |
| **Scope Ambiguity** | `brainstorming` | `grilling` / `grill-me` / `grill-with-docs` | Use `brainstorming` for model-driven design exploration. Recommend user invoke `/grill-with-docs` (in repo) or `/grill-me` (no repo) for relentless interview-driven decision trees; use `/wayfinder` (`[user-only]`) when effort spans multiple sessions. |
| **Bug / Failure** | `systematic-debugging` | `diagnosing-bugs` | Use `systematic-debugging` alone for deterministic bugs & multi-layer root-cause tracing. Pair `diagnosing-bugs` *only* for intermittent flakes or perf regressions needing a tight 100x repro loop first. |
| **Test-First Coding** | `tdd` (global) | `test-driven-development` / `tdd-workflow` | Prefer `tdd` (global) for interface-seam / mock-drift discipline; swap in `test-driven-development` or stack-specific TDD (`python-testing`, `django-tdd`, `springboot-tdd`) only when framework idioms dominate. |
| **Planning** | `writing-plans` | `to-spec` / `to-tickets` (`[user-only]`) | Use `writing-plans` for executable agent task plans; inform user to invoke `/to-spec` -> `/to-tickets` when running the `/grill-with-docs` -> `/implement-spec` pipeline. |
| **Code Review** | `code-review` (global) | `requesting-code-review` / `code-reviewer` agent | Global `code-review` overrides plugin copies; dispatch `security-reviewer` / `database-reviewer` / language-reviewer specialist agents for targeted domain audits. |
| **Verification & Ship** | `verification-before-completion` | `verification-loop` / `production-audit` | Always end with `verification-before-completion` as the final evidence gate. Add `production-audit` (pre-launch prod readiness) or `web-perimeter-owasp-2025-audit` (live edge/CDN checks) before releases. |

## 3. V7 Residual Ensemble Architecture & Quality-First Pre-Mortem

`scripts/decide-harness.mjs` (`v7-residual-ensemble`) fuses full-body `256`-dim multi-field embeddings, split binary `.cache/` (`index-meta-v3.json` + `embeddings-v3.bin` validated per file via `mtimeMs`/`size` + SHA-256), and a 4-head **V7 Residual Wide-and-Deep `NeuralBrain`**:
- **Stage 1 Hybrid Recall & Phrase Negative-Trigger Exclusion:** Evaluates lexical fit + `256`-dim cosine similarity + workspace/unrequested platform penalties, and demotes skills whose `"Do NOT use"` clauses match the prompt (`neuralDecision.negativeExcluded`).
- **Stage 2 16-Dim Candidate Neural Re-Ranking & Quality Gate:** Evaluates real per-candidate anchor coverage, `SYNERGY_ADJ` connectivity, protected-invariant collision checks, spec-clash relevance, and safety weights (`1.0` SAFE, `0.85` CAUTION, `0` BLOCKED). Remote candidates require `SAFE` and `quality >= 70` to displace strong local skills (`>= 18`).
- **Stage 3 2-Hop Synergy Walk, `gearHead` Fusion & Mutex Selection:** `40->96->64 (+skip)` predicts `intentHead`, `topologyHead`, and `gearHead` (`FAST_TRACK` / `CRAFT_OR_RISK` / `DEEP_ORCHESTRATED` / `PLAN_ONLY`); `predictExecutionGear()` fuses with risk/complexity rules; `--feedback good|bad|auto --retrain` logs and trains isolated per-user weights cleanly.

**Pre-Mortem Check (also enforced by `runQualityCritic`):**
*"If I execute ONLY these Core skills, what is the #1 way this task still fails?"*
- Missing auth/payment/PII check -> inject `security-review` / `common-security`.
- Destructive SQL/prod change -> inject `database-migrations` / `accidental-data-loss-prevention` / `production-audit`.
- Settled for weak local proxy on specialized tech -> re-run with `--remote` to compare vetted GitHub skills.

## 4. Execution Topology Selector

| Topology | When to Use |
| :--- | :--- |
| **Solo Sequential** | Single subsystem, 1–3 files, tightly coupled debugging or edits. |
| **Parallel `research` / `review` Subagents** | 5+ candidate skills to inspect, multi-repo/layer recon, or independent code + security + DB audits. |
| **Staged Plan / `run-workflow` / `implement-spec`** | Multi-module builds, 4+ independent tasks with explicit interfaces, or large fan-out pipelines. |

## 5. V7 Cognitive Engine, Invariants & Failure-Matched Guidance

- **Protected Negation Invariants (`scripts/thinking-engine.mjs`):** `extractProtectedInvariants()` captures *"without breaking / don't touch / preserve"* phrases, strips them from feature-building facets so protected modules never spawn unwanted feature workstreams, and enforces regression checks on them instead.
- **Vibe-Coder Rescue & Forensics:** `triageStackTraceAndVibe()` detects pasted runtime/build stack traces (`Hydration`, `CORS`, `TypeError`, `401`/`500`) + panic cues (`scopeLock: true`), expands reference vibes (`Linear`, `Stripe`, `Apple`, `Notion`, `Spotify`, `Vercel`), and `analyzeVibeRepoForensics()` scans for `GOD_FILE`, `CLIENT_SECRET_ENV`, and `MISSING_ENV_EXAMPLE`.
- **5 Cognitive Patterns & Reversibility Doors:** `classifyCognitivePattern()` picks `FIRST_PRINCIPLES_CONTRACT`, `BISECT_CAUSAL_TRACE`, `INVERT_PREMORTEM`, `DIVERGENT_CONVERGENT_COUNCIL`, or `CONTRACT_DAG_DECOMPOSITION`, scaling thinking effort (`low`–`max`) and gating irreversible `one-way-door` changes while `simulateSpecClashes()` catches `RSC + DOM motion` and `Edge + TCP` clashes upfront.
- **Progressive Context Slicing & Failure-Matched Recipes (`scripts/context-slicer.mjs`, `scripts/anti-slop-guard.mjs`):** Top-K ranks bundled `rules/*.md` and `references/*.md` per facet; emits skill-independent positive structural recipes for UI/backend shaping (`--no-taste` opt-out) and hard stop-gates only for high-consequence security/data/clean-git discipline.
