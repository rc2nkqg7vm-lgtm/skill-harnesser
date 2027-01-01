/**
 * Multi-workstream blueprint planner, monorepo complexity scorer, and
 * out-of-tree checkpoint manager for big, complex projects (skill-harnesser V5).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CLUSTER_DETECTORS = [
  {
    id: "architectureRefactor",
    title: "Architecture & Structural Refactor",
    re: /\b(architect|architecture|monorepo|modular|refactor|circular|coupling|hotspots|split|eliminate|packages|50-module|legacy|change-impact)\b/i,
    skillHints: ["codebase-design", "codebase-onboarding", "architecture-decision-records", "writing-plans", "hexagonal-architecture"],
    ruleHints: ["common-patterns", "typescript-patterns", "typescript-coding-style"],
    agentHints: ["code-architect", "architect", "refactor-cleaner", "code-explorer"],
    pkgPattern: /core|shared|common|lib|pkg/i,
  },
  {
    id: "debuggingRace",
    title: "Root-Cause Debugging & Stabilization",
    re: /\b(diagnose|race|intermittent|flaky|bug|bugs|crash|crashes|crashing|regression|slow|minutes|timeout|hang)\b/i,
    skillHints: ["systematic-debugging", "diagnosing-bugs", "docker-patterns"],
    ruleHints: ["common-testing", "typescript-patterns"],
    agentHints: ["performance-optimizer", "code-explorer"],
    pkgPattern: /worker|api|service/i,
  },
  {
    id: "databaseMigrations",
    title: "Database Schema & Zero-Downtime Migrations",
    re: /\b(postgres|postgresql|database|sql|schema|migration|migrations|prisma|drizzle|alembic|redis|ledger|outbox|transactions)\b/i,
    skillHints: ["database-migrations", "postgres-patterns", "redis-patterns", "accidental-data-loss-prevention"],
    ruleHints: ["postgres", "database", "common-patterns"],
    agentHints: ["database-reviewer"],
    pkgPattern: /db|database|prisma|migration|billing|ledger/i,
  },
  {
    id: "backendApi",
    title: "Backend Services, APIs & Async Workers",
    re: /\b(backend|api|apis|endpoint|endpoints|rest|graphql|grpc|worker|workers|webhook|webhooks|billing|stripe|kafka|microservice|microservices|service|services|event-driven)\b/i,
    skillHints: ["backend-patterns", "api-design", "fastapi-patterns", "workers-best-practices", "cookie-debugging"],
    ruleHints: ["typescript-patterns", "typescript-coding-style", "typescript-security", "workers"],
    agentHints: ["architect", "typescript-reviewer", "python-reviewer"],
    pkgPattern: /api|server|backend|service|worker|billing|stripe/i,
  },
  {
    id: "frontendUi",
    title: "Frontend Dashboard & Interactive UI",
    re: /\b(frontend|react|nextjs|vue|dashboard|ui|ux|analytics|component|website|webpage|web|landing|chart)\b/i,
    skillHints: ["frontend-design-direction", "impeccable", "unslop", "shadcn", "react-patterns", "modern-web-guidance", "liquid-glass", "dimensional-drawing", "hairline-adopt", "ascii-rest", "motion-foundations", "accessibility"],
    ruleHints: ["react-patterns", "react-coding-style", "react-hooks", "web-design-quality"],
    agentHints: ["react-reviewer", "a11y-architect"],
    pkgPattern: /web|ui|frontend|client|dashboard|app/i,
  },
  {
    id: "infraDeploy",
    title: "Infra, Observability, CI/CD & Rollout",
    re: /\b(docker|dockerfile|kubernetes|k8s|terraform|helm|ci|cd|canary|rollout|rollback|vercel|cloudflare|deploy|deployment|tracing|opentelemetry|infra)\b/i,
    skillHints: ["docker-patterns", "kubernetes-patterns", "terraform-patterns", "deployment-patterns", "vercel-cli", "canary-watch"],
    ruleHints: ["deployment", "web-security"],
    agentHints: ["deployment-expert", "performance-optimizer"],
    pkgPattern: /infra|deploy|ops|k8s|terraform/i,
  },
  {
    id: "authSecurity",
    title: "Auth, RBAC & Multi-Tenant Security",
    re: /\b(auth|authentication|authorization|rbac|multi-tenant|oauth|jwt|session|cookie|security|owasp|secret|secrets)\b/i,
    skillHints: ["security-review", "cookie-debugging", "web-perimeter-owasp-2025-audit"],
    ruleHints: ["react-security", "typescript-security", "web-security"],
    agentHints: ["security-reviewer"],
    pkgPattern: /auth|gateway|api|web/i,
  },
  {
    id: "testingE2E",
    title: "Integration, Contract & E2E Verification",
    re: /\b(e2e|playwright|integration|react-testing|vitest|pytest|ci gate|gates|tdd)\b/i,
    skillHints: ["e2e-testing", "react-testing", "tdd-workflow", "tdd", "verification-before-completion"],
    ruleHints: ["react-testing", "web-testing", "common-testing"],
    agentHints: ["e2e-runner", "tdd-guide", "pr-test-analyzer"],
    pkgPattern: /e2e|test|web|api/i,
  },
  {
    id: "mediaPipeline",
    title: "Visual & Audio Processing Pipeline (VPU/APU)",
    re: /\b(video|reel|ffmpeg|remotion|audio[- ]ducking|music[- ]bed|beat[- ]sync|motion[- ]graphics|colour[- ]grade|lufs|voiceover)\b/i,
    skillHints: ["ffmpeg-skill", "remotion-best-practices", "audio-ducking", "music-bed", "beat-sync", "motion-graphics", "camera-motion", "colour-grade"],
    ruleHints: ["web-design-quality"],
    agentHints: ["browser", "general"],
    pkgPattern: /media|video|audio|assets|studio/i,
  },
];

const SCALE_SIGNAL_RE =
  /\b(monorepo|multi-tenant|microservices|microservice|\d+-module|across|zero-downtime|end-to-end|orchestrate|subagent|subagents|staged workflow|event-driven|entire|50-module|multiple modules)\b/gi;

export function assessProjectComplexity({ facets = [], demandText = "", workspaceSignals = {} }) {
  const hay = `${demandText} ${facets.join(" ")} ${(workspaceSignals.detectedTags || []).join(" ")} ${(workspaceSignals.infraSignals || []).join(" ")}`.toLowerCase();
  const activeClusters = [];
  for (let i = 0; i < CLUSTER_DETECTORS.length; i += 1) {
    const c = CLUSTER_DETECTORS[i];
    if (c.re.test(hay)) activeClusters.push(c.id);
  }

  const scaleMatches = hay.match(SCALE_SIGNAL_RE) || [];
  const uniqueScaleSignals = new Set(scaleMatches.map((m) => m.toLowerCase()));
  const isMonorepo = workspaceSignals.repoScale === "monorepo";
  const hasInfraAndMigrations =
    (workspaceSignals.infraSignals?.length || 0) > 0 &&
    (workspaceSignals.migrationDirs?.length || 0) > 0;

  // Exclude pure single-surface frontend craft prompts from tripping complex orchestration
  const isComplexProject =
    activeClusters.length >= 3 ||
    (activeClusters.length >= 2 && (uniqueScaleSignals.size >= 1 || isMonorepo || hasInfraAndMigrations)) ||
    uniqueScaleSignals.size >= 2 ||
    isMonorepo;

  const complexityScore = Math.min(
    10,
    activeClusters.length * 1.5 +
      uniqueScaleSignals.size * 1.5 +
      (isMonorepo ? 2 : 0) +
      (hasInfraAndMigrations ? 1 : 0)
  );

  return {
    isComplexProject,
    complexityScore: Math.round(complexityScore * 10) / 10,
    activeClusters,
    scaleSignals: Array.from(uniqueScaleSignals),
    repoScale: workspaceSignals.repoScale || "single-package",
  };
}

function pickBestMatch(candidates, hintNames) {
  const byName = new Map();
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    const key = (c.nameLower || c.name.toLowerCase());
    if (!byName.has(key)) byName.set(key, c);
  }
  for (const h of hintNames) {
    const hit = byName.get(h);
    if (hit) return hit;
  }
  return null;
}

function pickPackagesForCluster(packages, pkgPattern) {
  if (!packages || packages.length === 0) return [];
  const matched = packages.filter((p) => pkgPattern.test(`${p.name} ${p.path}`));
  return matched.length > 0 ? matched : [];
}

export function buildWorkstreamBlueprint({
  demandText = "",
  facets = [],
  core = [],
  conditional = [],
  rules = [],
  agents = [],
  allSkills = [],
  allRules = [],
  allAgents = [],
  workspaceSignals = {},
  modelProfile = {},
  extractDirectives = null,
}) {
  const complexity = assessProjectComplexity({ facets, demandText, workspaceSignals });
  const candidatePool = [];
  const seenSkill = new Set();
  for (const item of [...core, ...conditional, ...allSkills]) {
    if (!item || item.userOnly) continue;
    const key = (item.nameLower || item.name.toLowerCase());
    if (seenSkill.has(key)) continue;
    seenSkill.add(key);
    candidatePool.push(item);
  }

  const rulePool = [];
  const seenRule = new Set();
  for (const r of [...rules, ...allRules]) {
    const key = (r.nameLower || r.name.toLowerCase());
    if (seenRule.has(key)) continue;
    seenRule.add(key);
    rulePool.push(r);
  }

  const agentPool = [];
  const seenAgent = new Set();
  for (const a of [...agents, ...allAgents]) {
    const key = (a.nameLower || a.name.toLowerCase());
    if (seenAgent.has(key)) continue;
    seenAgent.add(key);
    agentPool.push(a);
  }

  const packages = workspaceSignals.packages || [];
  const verifyCommands = workspaceSignals.verifyCommands || [];
  const useSubagents = Boolean(modelProfile.useSubagents);

  // Wave 0: Architecture, Framing & Baseline Gate
  const wave0Hints = [
    "writing-plans",
    "architecture-decision-records",
    "codebase-design",
    "codebase-onboarding",
    "change-impact",
    "brainstorming",
  ];
  const wave0Lead = pickBestMatch(candidatePool, wave0Hints) || core[0] || null;
  const wave0Support = wave0Hints
    .map((h) => pickBestMatch(candidatePool, [h]))
    .filter((s) => s && (!wave0Lead || s.name !== wave0Lead.name))
    .slice(0, 2);
  const wave0Agent = useSubagents
    ? pickBestMatch(agentPool, ["code-architect", "architect", "code-explorer", "planner"])
    : null;

  const wave0 = {
    id: "wave-0",
    title: "Architecture, Contracts & Baseline",
    parallelizable: false,
    dependsOn: [],
    leadSkill: wave0Lead ? { name: wave0Lead.name, path: wave0Lead.path } : null,
    supportingSkills: wave0Support.map((s) => ({ name: s.name, path: s.path })),
    specialistAgent: wave0Agent ? { name: wave0Agent.name, path: wave0Agent.path } : null,
    baselineVerify: verifyCommands[0] || "Verify baseline build/tests and lock schema + API contracts before coding.",
    deliverable: "Frozen subsystem boundaries, schema/API contracts, and failing baseline checks.",
  };

  // Wave 1: Disjoint Domain Execution Workstreams
  const workstreams = [];
  const hasDbCluster = complexity.activeClusters.includes("databaseMigrations");
  const hasDebugCluster = complexity.activeClusters.includes("debuggingRace");
  const wave1Order = ["debuggingRace", "databaseMigrations", "backendApi", "frontendUi", "mediaPipeline", "infraDeploy", "architectureRefactor"];

  for (const cid of wave1Order) {
    if (!complexity.activeClusters.includes(cid)) continue;
    // Skip redundant architecture Wave 1 stream if only Wave 0 framing was needed unless refactor is explicit
    if (cid === "architectureRefactor" && !/\b(refactor|circular|coupling|split|eliminate|clean|50-module|monorepo)\b/i.test(demandText)) {
      continue;
    }

    const detector = CLUSTER_DETECTORS.find((d) => d.id === cid);
    if (!detector) continue;

    // Prefer explicit curated domain skillHints first (starting with core/conditional, then local ecosystem)
    const hintPoolMatches = [];
    for (const hint of detector.skillHints) {
      const inSelected = [...core, ...conditional].find((s) => (s.nameLower || s.name.toLowerCase()) === hint);
      if (inSelected) {
        hintPoolMatches.push(inSelected);
        continue;
      }
      const inAll = pickBestMatch(candidatePool, [hint]);
      if (inAll) hintPoolMatches.push(inAll);
    }

    const regexFallback = [...core, ...conditional].filter((s) => {
      const hay = `${s.name} ${s.description || ""}`.toLowerCase();
      return detector.re.test(hay) && !hintPoolMatches.some((m) => m.name === s.name);
    });

    const lead = hintPoolMatches[0] || regexFallback[0] || null;
    const support = hintPoolMatches
      .concat(regexFallback)
      .filter((s, idx, arr) => s && (!lead || s.name !== lead.name) && arr.findIndex((x) => x.name === s.name) === idx)
      .slice(0, 2);

    const rule = pickBestMatch(rulePool, detector.ruleHints);
    const agent = useSubagents ? pickBestMatch(agentPool, detector.agentHints) : null;
    const matchedPkgs = pickPackagesForCluster(packages, detector.pkgPattern);
    const pkgLabel = matchedPkgs.map((p) => `${p.name} (${p.path})`).join(", ");

    const dependsOn = ["wave-0"];
    if (cid === "backendApi" && hasDbCluster) dependsOn.push("ws-databaseMigrations");
    if (cid === "backendApi" && hasDebugCluster) dependsOn.push("ws-debuggingRace");
    if (cid === "frontendUi" && hasDebugCluster) dependsOn.push("ws-debuggingRace");

    let scopeContract = pkgLabel
      ? `Own ${pkgLabel}. Do not modify unrelated subsystem directories.`
      : `Own ${detector.title} files only; coordinate shared types via Wave 0 contracts.`;
    if (cid === "databaseMigrations" && (workspaceSignals.migrationDirs?.length || 0) > 0) {
      scopeContract = `Own migrations in ${workspaceSignals.migrationDirs.join(", ")}${pkgLabel ? ` & ${pkgLabel}` : ""}. Keep migrations additive/reversible.`;
    }

    const directives =
      lead && extractDirectives
        ? extractDirectives(lead.path, lead.mtimeMs || 0)
        : { checklistSteps: [], antiPatterns: [] };

    const canParallelize =
      useSubagents &&
      modelProfile.profile !== "compact" &&
      cid !== "debuggingRace";

    workstreams.push({
      id: `ws-${cid}`,
      cluster: cid,
      title: detector.title,
      dependsOn,
      parallelizable: canParallelize,
      mode: canParallelize ? "parallel-subagent" : "sequential-inline",
      leadSkill: lead ? { name: lead.name, path: lead.path } : null,
      supportingSkills: support.map((s) => ({ name: s.name, path: s.path })),
      rule: rule ? { name: rule.name, path: rule.path } : null,
      specialistAgent: agent ? { name: agent.name, path: agent.path } : null,
      scopeContract,
      directives,
      subagentBrief: useSubagents
        ? `Role: ${detector.title} Implementer. Read ${lead ? lead.path : "Wave 0 plan"}${rule ? ` and rule ${rule.path}` : ""}. ${scopeContract} Verify changes before reporting.`
        : null,
    });
  }

  // Ensure Wave 1 never stays empty if complex scale triggers fired on general terms
  if (workstreams.length === 0 && core.length > 0) {
    const lead = core[0];
    workstreams.push({
      id: "ws-execution",
      cluster: "general",
      title: "Core System Execution",
      dependsOn: ["wave-0"],
      parallelizable: false,
      mode: "sequential-inline",
      leadSkill: { name: lead.name, path: lead.path },
      supportingSkills: core.slice(1).map((s) => ({ name: s.name, path: s.path })),
      rule: rules[0] ? { name: rules[0].name, path: rules[0].path } : null,
      specialistAgent: null,
      scopeContract: packages.length ? `Packages: ${packages.map((p) => p.name).join(", ")}` : "Scoped to Wave 0 task breakdown.",
      directives: extractDirectives ? extractDirectives(lead.path, lead.mtimeMs || 0) : { checklistSteps: [], antiPatterns: [] },
      subagentBrief: null,
    });
  }

  const wave1 = {
    id: "wave-1",
    title: useSubagents ? "Scoped Subsystem Workstreams" : "Sequential Workstream Slices (1 at a time)",
    dependsOn: ["wave-0"],
    parallelizable: useSubagents && workstreams.filter((w) => w.parallelizable).length >= 2,
    workstreams,
  };

  // Wave 2: Security Audit, Integration & E2E Verification Gate
  const wave2Leads = [
    pickBestMatch(candidatePool, ["security-review", "web-perimeter-owasp-2025-audit"]),
    pickBestMatch(candidatePool, ["e2e-testing", "production-audit", "code-review"]),
    pickBestMatch(candidatePool, ["verification-before-completion", "finishing-a-development-branch"]),
  ].filter((s, idx, arr) => s && arr.findIndex((x) => x.name === s.name) === idx);

  const wave2Agents = useSubagents
    ? ["security-reviewer", "e2e-runner", "database-reviewer"]
        .map((h) => pickBestMatch(agentPool, [h]))
        .filter(Boolean)
    : [];

  const wave2 = {
    id: "wave-2",
    title: "Integration, Security Audit & Verification Gate",
    dependsOn: workstreams.map((w) => w.id),
    parallelizable: false,
    skills: wave2Leads.map((s) => ({ name: s.name, path: s.path })),
    specialistAgents: wave2Agents.map((a) => ({ name: a.name, path: a.path })),
    verifyCommands:
      verifyCommands.length > 0
        ? verifyCommands
        : ["Run full integration/E2E suite, typecheck, and build with exit code 0 before completion."],
  };

  const orchestrationSkill = useSubagents
    ? pickBestMatch(candidatePool, ["subagent-driven-development", "dispatching-parallel-agents", "team-agent-orchestration"])
    : pickBestMatch(candidatePool, ["executing-plans", "writing-plans"]);

  return {
    complexity,
    orchestrationSpine: orchestrationSkill
      ? { name: orchestrationSkill.name, path: orchestrationSkill.path }
      : null,
    waves: [wave0, wave1, wave2],
    reHarnessTriggers: [
      "Re-run decide-harness.mjs if Wave 0 discovers an undetected stack or shifts dependencies.",
      "Re-run verifyCommands before marking Wave 2 done.",
    ],
  };
}

export function resolveCheckpointPath(cacheDir, cwd, customFile = "", userId = "") {
  if (customFile) return path.resolve(customFile);
  const repoHash = crypto.createHash("sha256").update(path.resolve(cwd)).digest("hex").slice(0, 12);
  if (userId) {
    const userHash = crypto.createHash("sha256").update(String(userId)).digest("hex").slice(0, 12);
    return path.join(cacheDir, "users", userHash, "checkpoints", `${repoHash}.json`);
  }
  return path.join(cacheDir, "checkpoints", `${repoHash}.json`);
}

function writeAtomicJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

export function loadCheckpoint(checkpointPath) {
  if (!checkpointPath || !fs.existsSync(checkpointPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
    return parsed && Array.isArray(parsed.waves) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCheckpoint(checkpointPath, blueprint, demandText, cwd) {
  const existing = loadCheckpoint(checkpointPath);
  const wavesState = blueprint.waves.map((w, idx) => {
    const prev = Array.isArray(existing?.waves) ? existing.waves.find((pw) => pw.id === w.id) : null;
    const base = {
      id: w.id,
      title: w.title,
      status: prev ? prev.status : idx === 0 ? "in_progress" : "pending",
    };
    if (w.workstreams) {
      base.workstreams = w.workstreams.map((ws) => {
        const prevWs = prev?.workstreams?.find((p) => p.id === ws.id);
        return { id: ws.id, title: ws.title, status: prevWs ? prevWs.status : "pending" };
      });
    }
    return base;
  });

  const payload = {
    version: 1,
    cwd: path.resolve(cwd),
    demand: demandText,
    updatedAt: new Date().toISOString(),
    waves: wavesState,
  };
  writeAtomicJson(checkpointPath, payload);
  return payload;
}

export function completeCheckpointWave(checkpointPath, targetId, targetStatus = "done") {
  const cp = loadCheckpoint(checkpointPath);
  if (!cp) return null;
  const nextStatus = targetStatus === "failed" ? "failed" : "done";

  for (const wave of cp.waves) {
    if (wave.id === targetId) {
      wave.status = nextStatus;
      if (wave.workstreams) {
        for (const ws of wave.workstreams) ws.status = nextStatus;
      }
    } else if (wave.workstreams) {
      for (const ws of wave.workstreams) {
        if (ws.id === targetId) ws.status = nextStatus;
      }
      if (wave.workstreams.length > 0 && wave.workstreams.every((ws) => ws.status === "done")) {
        wave.status = "done";
      } else if (wave.workstreams.some((ws) => ws.status === "failed")) {
        wave.status = "failed";
      }
    }
  }

  cp.recoveryRequired = cp.waves.some(
    (w) => w.status === "failed" || (w.workstreams && w.workstreams.some((ws) => ws.status === "failed"))
  );

  // Advance first pending wave only when no wave is currently failing or in progress
  const hasInProgress = cp.waves.some((w) => w.status === "in_progress");
  if (!hasInProgress && !cp.recoveryRequired) {
    const nextPending = cp.waves.find((w) => w.status === "pending");
    if (nextPending) nextPending.status = "in_progress";
  }

  cp.updatedAt = new Date().toISOString();
  writeAtomicJson(checkpointPath, cp);
  return cp;
}
