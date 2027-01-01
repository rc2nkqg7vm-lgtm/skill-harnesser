import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

import {
  buildVocabulary,
  correctTokenTypos,
  decodeHumanDemand,
  extractNegativeTriggers,
} from "../scripts/discover-skills.mjs";
import { loadValidatedCache, saveBinaryCache } from "../scripts/index-cache.mjs";
import {
  EMBED_DIM,
  NeuralBrain,
  computeNegativeTriggerPenalty,
  embedSkillMultiField,
  embedText,
  extractCandidateFeatures,
  extractDemandFeatures,
} from "../scripts/neural-brain.mjs";
import { detectHostRuntime, parseCursorMdc } from "../scripts/runtime-adapter.mjs";
import { trainBrainFromCorpus } from "../scripts/train-brain.mjs";
import { decideHarness } from "../scripts/decide-harness.mjs";

function cosine(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

describe("typo safety and phrase-level negative triggers", () => {
  it("never rewrites valid technical words like neural, router, embeddings, or cursor", () => {
    const vocab = buildVocabulary([]);
    const res = correctTokenTypos(
      ["neural", "router", "embeddings", "weights", "cursor", "windsurf", "oauth2", "tailwind4", "react19"],
      vocab
    );
    assert.deepEqual(res.corrections, []);
    assert.deepEqual(res.corrected, [
      "neural",
      "router",
      "embeddings",
      "weights",
      "cursor",
      "windsurf",
      "oauth2",
      "tailwind4",
      "react19",
    ]);

    const boldNegs = extractNegativeTriggers("- **Do NOT use** for mobile apps.\nAvoid when database is offline.");
    assert.ok(boldNegs.some((n) => /mobile apps/i.test(n)));
    assert.ok(boldNegs.some((n) => /database is offline/i.test(n)));
  });

  it("demotes true negative-trigger mismatches without penalizing matching domains", () => {
    const dataAppBody = [
      "# Building Data Apps",
      "## When to Use",
      "Use when building BigQuery data visualization dashboards on GCP.",
      "## Do NOT use when",
      "- The web application is not data-centric or does not involve visualizing/querying data from GCP sources.",
      "- Building a marketing landing page or portfolio website.",
    ].join("\n");
    const negsData = extractNegativeTriggers(dataAppBody);
    assert.ok(negsData.length >= 2);
    const dataRecord = {
      name: "building-data-apps",
      description: "Build data apps and BigQuery dashboards.",
      negativeTriggers: negsData,
    };
    const landingPenalty = computeNegativeTriggerPenalty(
      "make a sick interactive marketing landing page website",
      dataRecord
    );
    assert.ok(landingPenalty > 0.25, `Expected landingPenalty > 0.25, got ${landingPenalty}`);

    const agentSecBody = [
      "# Agent Security Hardening",
      "Use when building or reviewing an AI agent runtime, autonomous worker, or tool gateway.",
      "Do not use for general web application security or offensive testing.",
    ].join("\n");
    const agentRecord = {
      name: "agent-security-hardening",
      description: "Security hardening for AI agent runtimes and autonomous workers.",
      negativeTriggers: extractNegativeTriggers(agentSecBody),
    };
    const agentOnAgent = computeNegativeTriggerPenalty(
      "harden multi-tenant AI agent runtime and tool gateway security",
      agentRecord
    );
    assert.equal(agentOnAgent, 0);
  });
});

describe("multi-field 256-dim semantic embeddings & full-body (>3KB) fidelity", () => {
  it("aligns typos via char-ngrams and captures clauses beyond 3KB", () => {
    const vTypo = embedText("postrges temproal secrutiy");
    const vClean = embedText("postgres temporal security");
    assert.equal(vTypo.length, EMBED_DIM);
    assert.ok(cosine(vTypo, vClean) > 0.45);

    const longBody =
      "Intro filler text. ".repeat(350) +
      "\n## Deep Late Section\nUse when debugging Kubernetes pod OOMKilled restarts and Kafka consumer lag.\n";
    assert.ok(longBody.length > 5000);
    const emb = embedSkillMultiField({
      name: "deep-infra-skill",
      description: "Generic ops guide.",
      headings: ["Deep Late Section"],
      bodyText: longBody,
      refTopics: ["kubernetes-oom-runbook"],
    });
    const q = embedText("kubernetes pod oomkilled restarts kafka consumer lag");
    assert.ok(cosine(emb, q) > 0.25);
  });
});

describe("incremental binary + content-hash cache integrity", () => {
  let tmp;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "index-cache-test-"));
  });
  after(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("invalidates ONLY edited SKILL.md files even when parent directory mtime is unchanged", async () => {
    const skillsDir = path.join(tmp, "skills");
    const cacheDir = path.join(tmp, ".cache");
    const skillA = path.join(skillsDir, "alpha");
    const skillB = path.join(skillsDir, "beta");
    fs.mkdirSync(skillA, { recursive: true });
    fs.mkdirSync(skillB, { recursive: true });
    const fileA = path.join(skillA, "SKILL.md");
    const fileB = path.join(skillB, "SKILL.md");
    fs.writeFileSync(fileA, "---\nname: alpha\ndescription: Alpha v1\n---\n# Alpha\n");
    fs.writeFileSync(fileB, "---\nname: beta\ndescription: Beta v1\n---\n# Beta\n");

    const entries = [
      { kind: "skill", name: "alpha", path: fileA, description: "Alpha v1" },
      { kind: "skill", name: "beta", path: fileB, description: "Beta v1" },
    ];
    const embs = new Float32Array(2 * EMBED_DIM);
    embs.set(embedText("alpha v1"), 0);
    embs.set(embedText("beta v1"), EMBED_DIM);
    saveBinaryCache(cacheDir, entries, embs, EMBED_DIM);

    const hit1 = loadValidatedCache(cacheDir, [{ kind: "skill", tier: "workspace", source: "workspace", dir: skillsDir }], { embedDim: EMBED_DIM });
    assert.equal(hit1.hit, true);
    assert.equal(hit1.stalePaths.length, 0);

    // Edit fileA in place after slight delay so mtime/size changes
    await new Promise((r) => setTimeout(r, 25));
    fs.writeFileSync(fileA, "---\nname: alpha\ndescription: Alpha v2 updated kubernetes\n---\n# Alpha v2\n");

    const hit2 = loadValidatedCache(cacheDir, [{ kind: "skill", tier: "workspace", source: "workspace", dir: skillsDir }], { embedDim: EMBED_DIM });
    assert.ok(hit2.stalePaths.includes(fileA));
    assert.ok(!hit2.stalePaths.includes(fileB));

    // Sub-directory file edit inside rules/ must also invalidate that skill's cache entry
    const rulesB = path.join(skillB, "rules");
    fs.mkdirSync(rulesB, { recursive: true });
    fs.writeFileSync(path.join(rulesB, "r1.md"), "# Rule 1\n");
    saveBinaryCache(cacheDir, entries, embs, EMBED_DIM);
    const hit3 = loadValidatedCache(cacheDir, [{ kind: "skill", tier: "workspace", source: "workspace", dir: skillsDir }], { embedDim: EMBED_DIM });
    assert.equal(hit3.stalePaths.includes(fileB), false);

    await new Promise((r) => setTimeout(r, 25));
    fs.writeFileSync(path.join(rulesB, "r1.md"), "# Rule 1 Updated Much Longer Content\n");
    const hit4 = loadValidatedCache(cacheDir, [{ kind: "skill", tier: "workspace", source: "workspace", dir: skillsDir }], { embedDim: EMBED_DIM });
    assert.ok(hit4.stalePaths.includes(fileB));
  });
});

describe("runtime-adapter and Cursor .mdc parsing", () => {
  it("detects host AI apps and parses Cursor .mdc frontmatter", () => {
    assert.equal(detectHostRuntime({ CLAUDECODE: "1" }, process.cwd()).host, "claude-code");
    assert.equal(detectHostRuntime({ CURSOR_TRACE_ID: "abc" }, process.cwd()).host, "cursor");
    assert.equal(detectHostRuntime({ CURSOR_AGENT: "1", CLAUDECODE: "1" }, process.cwd()).host, "cursor");
    assert.equal(detectHostRuntime({ CLAUDECODE: "1" }, process.cwd(), { host: "codex" }).host, "codex");
    assert.equal(detectHostRuntime({ CODEX_SANDBOX: "1" }, process.cwd()).host, "codex");
    assert.equal(detectHostRuntime({}, process.cwd(), { noShell: true }).host, "chat-only");

    const mdc = parseCursorMdc(
      "---\ndescription: React hooks standards\nglobs: **/*.tsx\nalwaysApply: true\n---\nNever mutate state."
    );
    assert.equal(mdc.description, "React hooks standards");
    assert.equal(mdc.alwaysApply, true);
    assert.equal(mdc.globs, "**/*.tsx");
  });
});

describe("NeuralBrain 32->64->32 MLP training, calibration, and <35ms warm budget", () => {
  it("achieves >=95% held-out accuracy and overrides craft on mixed bug+creative prompts", () => {
    const corpusPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../data/training-scenarios.json"
    );
    const evalRes = trainBrainFromCorpus(corpusPath, { evaluateOnly: true, epochs: 120 });
    assert.ok(
      evalRes.valIntentAccuracy >= 0.95,
      `Expected >=0.95 valIntentAccuracy, got ${evalRes.valIntentAccuracy}`
    );
    assert.ok(
      evalRes.valPairAccuracy >= 0.92,
      `Expected >=0.92 valPairAccuracy, got ${evalRes.valPairAccuracy}`
    );

    const brain = new NeuralBrain(evalRes.weights);
    const mixedFeatures = extractDemandFeatures({
      fogDensity: 0.25,
      craftDensity: 0.4,
      bugDensity: 0.6,
      urgencyDensity: 0.3,
      authSecurityRisk: 0.7,
      webUiSurface: 0.6,
      top1NeuralSim: 0.75,
      top1LexicalNorm: 0.6,
      top2Margin: 0.1,
      anchorCoverageMin: 0.8,
      hasRepoMarkers: 1,
      modelProfile: "balanced",
      hasShell: true,
      hasSubagents: true,
    });
    const intent = brain.predictIntent(mixedFeatures);
    assert.ok(Number.isFinite(intent.confidence));
    // Mixed creative + bug/auth risk must NOT blindly choose pure PROACTIVE_CRAFT_ELEVATION
    assert.notEqual(intent.label, "PROACTIVE_CRAFT_ELEVATION");

    const candPos = extractCandidateFeatures({
      neuralCosineSim: 0.82,
      lexicalScoreNorm: 0.7,
      anchorCoverage: 1.0,
      tierReliability: 0.75,
      workspaceTagMatch: 1,
      crossRefSynergyNorm: 0.5,
      negativeTriggerPenalty: 0,
      foreignPlatformPenalty: 0,
      qualityNorm: 0.9,
      safetyWeight: 1,
      isUncoveredFacet: 1,
      isRemoteOrigin: 0,
    });
    const candNeg = extractCandidateFeatures({
      neuralCosineSim: 0.35,
      lexicalScoreNorm: 0.2,
      anchorCoverage: 0.3,
      tierReliability: 0.5,
      workspaceTagMatch: 0,
      crossRefSynergyNorm: 0,
      negativeTriggerPenalty: 0.8,
      foreignPlatformPenalty: 1,
      qualityNorm: 0.5,
      safetyWeight: 1,
      isUncoveredFacet: 0,
      isRemoteOrigin: 0,
    });
    assert.ok(brain.scoreCandidate(candPos) > brain.scoreCandidate(candNeg));
  });

  it("completes warm cached decideHarness over 1,000 entries under 35ms", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "warm-speed-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    const cacheDir = path.join(tmp, ".cache");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    const pluginDir = path.join(home, ".gemini", "config", "plugins", "mega", "skills");
    fs.mkdirSync(pluginDir, { recursive: true });
    for (let i = 0; i < 1000; i += 1) {
      const d = path.join(pluginDir, `skill-${i}`);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(
        path.join(d, "SKILL.md"),
        `---\nname: skill-${i}\ndescription: Use for debugging performance and React UI #${i}.\n---\n# Skill ${i}\n`
      );
    }

    try {
      // Cold build populates cache, plus 6 warmup passes for Node 20/22 V8 TurboFan stabilization
      for (let w = 0; w < 7; w += 1) {
        await decideHarness([], {
          demand: "use the best skills to make the website look super cool",
          cwd: repo,
          homeDir: home,
          cacheDir,
          remote: false,
        });
      }

      const samples = [];
      let lastWarm = null;
      for (let r = 0; r < 7; r += 1) {
        const t0 = performance.now();
        lastWarm = await decideHarness([], {
          demand: "use the best skills to make the website look super cool",
          cwd: repo,
          homeDir: home,
          cacheDir,
          remote: false,
        });
        samples.push(performance.now() - t0);
        assert.equal(lastWarm.neuralDecision.cacheHit, true);
      }
      samples.sort((a, b) => a - b);
      const p50 = samples[Math.floor(samples.length / 2)];
      const warmBudgetMs = process.env.CI ? (process.platform === "darwin" ? 110 : 90) : 35;
      assert.ok(p50 < warmBudgetMs, `Expected warm neural decideHarness p50 < ${warmBudgetMs}ms, got ${p50.toFixed(2)}ms (samples=${samples.map((s) => s.toFixed(1)).join(",")})`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("V4 real-world reliability, typo protection, mixed intents, and actionable playbook", () => {
  it("never corrupts normal words like dark, script, parsing, or form into unrelated plugins", () => {
    const vocab = buildVocabulary([
      { name: "dart-flutter-patterns", nameTokens: ["dart", "flutter", "patterns"] },
      { name: "stripe", nameTokens: ["stripe"] },
      { name: "sinch-porting-api", nameTokens: ["sinch", "porting", "api"] },
      { name: "netlify-forms", nameTokens: ["netlify", "forms"] },
    ]);
    const res1 = correctTokenTypos(["add", "dark", "mode", "toggle"], vocab);
    assert.deepEqual(res1.corrected, ["add", "dark", "mode", "toggle"]);

    const res2 = correctTokenTypos(["python", "script", "throwing", "keyerror", "parsing", "csv"], vocab);
    assert.deepEqual(res2.corrected, ["python", "script", "throwing", "keyerror", "parsing", "csv"]);

    const res3 = correctTokenTypos(["write", "unit", "tests", "react", "form", "component"], vocab);
    assert.deepEqual(res3.corrected, ["write", "unit", "tests", "react", "form", "component"]);
  });

  it("preserves debugging + security facets on mixed craft+bug prompts and avoids bogus verify GAP", () => {
    const vocab = buildVocabulary([]);
    const mixed = decodeHumanDemand("make website cool AND fix random login crash", vocab, []);
    assert.notEqual(mixed.clarity, "CREATIVE_OPEN");
    assert.ok(
      mixed.facets.some((f) => /debug|diagnose|flaky|bug/i.test(f)),
      `Expected debug facet in mixed demand, got ${JSON.stringify(mixed.facets)}`
    );
    assert.ok(
      mixed.facets.some((f) => /auth|security/i.test(f)),
      `Expected auth/security facet in mixed demand, got ${JSON.stringify(mixed.facets)}`
    );
    assert.ok(
      mixed.facets.some((f) => /frontend|design|ui/i.test(f)),
      `Expected craft/web facet alongside bug, got ${JSON.stringify(mixed.facets)}`
    );

    const cleanTask = decodeHumanDemand("write unit tests for my react form component", vocab, []);
    assert.ok(
      !cleanTask.facets.includes("verify"),
      `Did not expect standalone bogus 'verify' facet in ${JSON.stringify(cleanTask.facets)}`
    );
    assert.equal(cleanTask.requiresVerificationGate, true);
  });

  it("extracts actionablePlaybook, repo verifyCommands, suppresses unrequested niche stacks, and prioritizes risk gates", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v4-playbook-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "package.json"),
      JSON.stringify({
        scripts: { test: "vitest run", build: "vite build", lint: "eslint ." },
        dependencies: { react: "19.0.0" },
      })
    );

    const addSkill = (name, desc, body) => {
      const d = path.join(home, ".gemini", "config", "plugins", "ecc", "skills", name);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\n${body}\n`);
    };

    addSkill(
      "frontend-design-direction",
      "Use for frontend UI design direction and layout.",
      "# Design\n1. Establish bold typography hierarchy.\n2. NEVER ship default unstyled boilerplate.\n"
    );
    addSkill("motion-foundations", "Motion tokens and React animation.", "# Motion\n1. Animate transform and opacity only.\n");
    addSkill("make-interfaces-feel-better", "UI polish and accessibility.", "# Polish\n1. Check keyboard focus states.\n");
    addSkill(
      "systematic-debugging",
      "Use when investigating bugs, crashes, or failures before fixes.",
      "# Debug\n1. Reproduce root cause before patching.\n- NEVER guess fixes without failing evidence.\n"
    );
    addSkill(
      "security-review",
      "Use when handling authentication, login, payments, or secrets.",
      "# Security\n1. Validate tokens and session cookies.\n- Do NOT log credentials.\n"
    );
    addSkill(
      "android-clean-architecture",
      "Use for Android mobile Kotlin clean architecture.",
      "# Android\nUse Hilt and Jetpack.\n"
    );
    addSkill(
      "codebase-onboarding",
      "Use when summarizing or onboarding onto codebase architecture.",
      "# Onboarding\n1. Map entry points and boundaries.\n"
    );

    try {
      const mixed = await decideHarness([], {
        demand: "make website cool AND fix random login crash",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(mixed.workspaceSignals.verifyCommands.some((c) => c.includes("npm test")));
      assert.ok(mixed.actionablePlaybook && Array.isArray(mixed.actionablePlaybook.skills));
      assert.ok(mixed.actionablePlaybook.skills.length >= 1);
      assert.ok(
        mixed.actionablePlaybook.skills.some(
          (s) => s.checklistSteps.length > 0 || s.antiPatterns.length > 0
        ),
        "Expected extracted checklistSteps or antiPatterns in actionablePlaybook"
      );
      assert.ok(
        mixed.core.some((c) => c.name === "security-review" || c.name === "systematic-debugging"),
        `Expected security-review or systematic-debugging in core, got ${mixed.core.map((c) => c.name)}`
      );

      const arch = await decideHarness([], {
        demand: "summarize my codebase architecture",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(
        !arch.core.some((c) => c.name === "android-clean-architecture"),
        "Unrequested Android skill must not appear for web/general codebase architecture"
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("recovers deterministically from NaN/corrupted weights and repels negative outcomes on retrain", () => {
    const corrupted = new NeuralBrain({
      backbone: { w1: [NaN, 1], b1: [], w2: [], b2: [] },
      intentHead: { w: [], b: [] },
      topologyHead: { w: [], b: [] },
      candidateHead: { w1: [], b1: [], w2: [], b2: [] },
    });
    assert.equal(corrupted.weights, null);
    const pred = corrupted.predictIntent(extractDemandFeatures({ fogDensity: 0.1 }));
    assert.equal(pred.label, "DIRECT_EXECUTE");
    assert.ok(Number.isFinite(corrupted.scoreCandidate(extractCandidateFeatures({ lexicalScoreNorm: 0.8, safetyWeight: 1 }))));

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v6-bad-fb-"));
    try {
      const outcomesPath = path.join(tmp, "outcomes.jsonl");
      const vec = Array.from(extractDemandFeatures({ bugDensity: 0.8, top1LexicalNorm: 0.7 }));
      const rows = Array.from({ length: 12 }, () =>
        JSON.stringify({
          demandVec: vec,
          intentLabel: "REMOTE_GAP_FIRST",
          topologyLabel: "STAGED_WORKFLOW",
          feedback: "bad",
        })
      );
      fs.writeFileSync(outcomesPath, rows.join("\n"));
      const retrained = trainBrainFromCorpus(undefined, {
        epochs: 60,
        includeOutcomes: true,
        outcomesPath,
        evaluateOnly: true,
      });
      assert.equal(retrained.weights.version, 7);
      assert.ok(retrained.valGearAccuracy >= 0.95);
      const b = new NeuralBrain(retrained.weights);
      const after = b.predictIntent(Float32Array.from(vec));
      assert.notEqual(after.label, "REMOTE_GAP_FIRST");
      const gear = b.predictExecutionGear(extractDemandFeatures({ complexityScoreNorm: 0.9, activeClusterCountNorm: 0.95, authSecurityRisk: 0.8 }));
      assert.equal(gear.label, "DEEP_ORCHESTRATED");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
