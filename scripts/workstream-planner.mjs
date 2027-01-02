#!/usr/bin/env node
/**
 * Workstream Planner & Topologically Sorted Subagent Dispatcher:
 * - Resolves B7: builds dispatchWaves topologically over dependsOn (ws-databaseMigrations before ws-backendApi)
 * - Resolves B13: surfaces compiled modelPromptBrief & fd-safe repo secret/monolith smells in default output
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { compileModelPromptAdapter, detectHostRuntime, inferModelProfile } from "./model-profiles.mjs";

const CLUSTERS = [
  { id: "debuggingRace", title: "Root-Cause Debugging", re: /\b(?:debug|race|flaky|bug|crash|regression|timeout)\b/i, writeGlobs: ["src/**", "tests/**"] },
  { id: "databaseMigrations", title: "Database Migrations", re: /\b(?:postgres|postgresql|database|sql|schema|migration|migrations|prisma|drizzle|redis)\b/i, writeGlobs: ["migrations/**", "prisma/**", "src/db/**"] },
  { id: "backendApi", title: "Backend APIs", re: /\b(?:backend|api|endpoint|rest|graphql|worker|webhook|stripe|billing|server|service)\b/i, writeGlobs: ["src/api/**", "services/**", "server/**"] },
  { id: "frontendUi", title: "Frontend UI", re: /\b(?:frontend|react|nextjs|vue|dashboard|ui|component|website|landing)\b/i, writeGlobs: ["src/app/**", "src/components/**", "apps/web/**"] },
  { id: "infraDeploy", title: "Infra & CI/CD", re: /\b(?:docker|kubernetes|terraform|ci|cd|deploy|deployment|canary)\b/i, writeGlobs: [".github/**", "infra/**", "deploy/**"] },
];

export function scanRepoSmells(cwd, maxFiles = 60) {
  const smells = [];
  if (!cwd || !fs.existsSync(cwd)) return smells;
  let scanned = 0;

  const walk = (dir, depth) => {
    if (depth > 3 || scanned >= maxFiles) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      if (scanned >= maxFiles) break;
      if (ent.isDirectory()) {
        if (/^(?:node_modules|\.git|dist|build|\.next|\.cache)$/i.test(ent.name)) continue;
        walk(path.join(dir, ent.name), depth + 1);
      } else if (ent.isFile() && /\.(?:js|mjs|ts|tsx|jsx|py)$/i.test(ent.name)) {
        scanned += 1;
        const fp = path.join(dir, ent.name);
        let fd = null;
        try {
          fd = fs.openSync(fp, "r");
          const st = fs.fstatSync(fd);
          if (st.size > 512000) continue;
          const text = fs.readFileSync(fd, "utf8");
          if (text.split("\n").length > 400) {
            smells.push({ code: "GOD_FILE", file: path.relative(cwd, fp), detail: ">400 lines — split cleanly." });
          }
          if (/NEXT_PUBLIC_[A-Z0-9_]*(?:SECRET|KEY|TOKEN|PRIVATE)/i.test(text) || /\bsk_live_[A-Za-z0-9]+/.test(text)) {
            smells.push({ code: "CLIENT_SECRET_ENV", file: path.relative(cwd, fp), detail: "Potential client-exposed secret." });
          }
        } catch {
          // Ignore unreadable file
        } finally {
          if (fd !== null) {
            try {
              fs.closeSync(fd);
            } catch {
              // Ignore close error
            }
          }
        }
      }
    }
  };

  walk(cwd, 0);
  return smells;
}

export function buildWorkstreamBlueprint({ demandText = "", skills = [] } = {}) {
  const lower = String(demandText || "").toLowerCase();
  const active = CLUSTERS.filter((c) => c.re.test(lower));
  const hasDb = active.some((c) => c.id === "databaseMigrations");
  const hasDebug = active.some((c) => c.id === "debuggingRace");

  const workstreams = active.map((c) => {
    const dependsOn = ["wave-0"];
    if (c.id === "backendApi" && hasDb) dependsOn.push("ws-databaseMigrations");
    if (c.id === "backendApi" && hasDebug) dependsOn.push("ws-debuggingRace");
    if (c.id === "frontendUi" && hasDebug) dependsOn.push("ws-debuggingRace");
    const leadSkill = skills.find((s) => c.re.test(`${s.name} ${s.description || ""}`)) || null;

    return {
      id: `ws-${c.id}`,
      cluster: c.id,
      title: c.title,
      dependsOn,
      parallelizable: c.id !== "debuggingRace",
      writeGlobs: c.writeGlobs,
      leadSkill: leadSkill ? { name: leadSkill.name, path: leadSkill.path } : null,
    };
  });

  return {
    waves: [
      { id: "wave-0", title: "Contracts & Baseline", dependsOn: [] },
      { id: "wave-1", title: "Execution Streams", workstreams },
      { id: "wave-2", title: "Integration & Verification", dependsOn: workstreams.map((w) => w.id) },
    ],
  };
}

/**
 * Topologically orders packets into execution waves so no stream starts before its dependsOn.
 */
function buildTopologicalWaves(packets, maxConcurrent) {
  const remaining = new Map(packets.map((p) => [p.workstreamId, p]));
  const completed = new Set(["wave-0"]);
  const waves = [];

  while (remaining.size > 0) {
    const ready = [];
    for (const pkt of remaining.values()) {
      const depsMet = (pkt.dependsOn || []).every((d) => completed.has(d) || !remaining.has(d));
      if (depsMet) ready.push(pkt.workstreamId);
    }
    if (ready.length === 0) {
      // Defensive cycle break
      ready.push(remaining.keys().next().value);
    }
    const batch = ready.slice(0, Math.max(1, maxConcurrent || 1));
    waves.push(batch);
    for (const id of batch) {
      remaining.delete(id);
      completed.add(id);
    }
  }
  return waves;
}

export function compileSubagentDispatchPlan({ workstreamBlueprint, modelProfile = {} } = {}) {
  const w1 = (workstreamBlueprint?.waves || []).find((w) => w.id === "wave-1");
  const streams = w1?.workstreams || [];
  if (!modelProfile.useSubagents || streams.length === 0) {
    return { enabled: false, dispatchWaves: [], packets: [] };
  }

  const maxConcurrent = modelProfile.profile === "reasoning" ? 4 : 2;
  const packets = streams.map((ws) => ({
    workstreamId: ws.id,
    cluster: ws.cluster,
    dependsOn: ws.dependsOn,
    writeGlobs: ws.writeGlobs,
    doNotTouch: streams.filter((o) => o.id !== ws.id).map((o) => `${o.id} owned paths`),
    leadSkill: ws.leadSkill,
  }));

  return {
    enabled: true,
    maxConcurrent,
    dispatchWaves: buildTopologicalWaves(packets, maxConcurrent),
    packets,
  };
}

export function formatWorkstreamReport({ cwd = process.cwd(), demandText = "", modelProfile = null, compiledAdapter = null, skills = [] } = {}) {
  const profile = modelProfile || inferModelProfile("auto");
  const blueprint = buildWorkstreamBlueprint({ demandText, skills });
  const dispatch = compileSubagentDispatchPlan({ workstreamBlueprint: blueprint, modelProfile: profile });
  const smells = scanRepoSmells(cwd);
  const adapter = compiledAdapter || compileModelPromptAdapter(profile, { goal: demandText });

  const lines = [
    `Host: ${detectHostRuntime().host} | Model: ${profile.modelFamily} (${profile.profile})`,
    `Dispatch Waves: ${dispatch.dispatchWaves.map((w) => `[${w.join(", ")}]`).join(" -> ") || "inline"}`,
  ];
  if (smells.length > 0) {
    lines.push("### Repo Smells");
    for (const s of smells) lines.push(`- [${s.code}] ${s.file}: ${s.detail}`);
  }
  if (adapter?.compiledPrompt) {
    lines.push("### Model Prompt Adapter");
    lines.push(adapter.compiledPrompt);
  }
  return lines.join("\n");
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let demandFile = "";
  let cwd = process.cwd();
  let model = "auto";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--demand-file" && i + 1 < argv.length) demandFile = argv[++i];
    else if (argv[i] === "--cwd" && i + 1 < argv.length) cwd = argv[++i];
    else if (argv[i] === "--model" && i + 1 < argv.length) model = argv[++i];
  }
  if (!demandFile) {
    console.log("Usage: node scripts/workstream-planner.mjs --demand-file <txt> [--cwd <dir>] [--model <name>]");
    process.exit(0);
  }
  const text = fs.readFileSync(path.resolve(demandFile), "utf8");
  console.log(formatWorkstreamReport({ cwd, demandText: text, modelProfile: inferModelProfile(model) }));
}
