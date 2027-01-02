#!/usr/bin/env node
/**
 * Skill Harnesser Unified Orchestrator (v7.01.020127 / 7.1.20127):
 * Connects all modular guards & planning tools without duplicating logic:
 * - skill-audit (shell-safe --demand-file, redaction, opt-in --search)
 * - constraint-keeper (verbatim constraints + baseSha snapshot)
 * - routing-test-kit (multi-host plugin discovery, typo/fuzzy decode, read-only neural advisory)
 * - craft-mastery & media-pipeline (UI/API recipes, 6-pillar craft, context-safe AV specs)
 * - workstream-planner & model-profiles (topological subagent waves, smells, per-model prompt)
 * - clean-git (added-line secret & URI diff guard)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { cleanGitAudit } from "./clean-git.mjs";
import { captureBaselineSnapshot, extractUserConstraints } from "./constraint-keeper.mjs";
import { buildAntiSlopAndMasteryContract, matchCraftCatalog } from "./craft-mastery.mjs";
import { buildMediaPipeline } from "./media-pipeline.mjs";
import { compileModelPromptAdapter, detectHostRuntime, inferModelProfile } from "./model-profiles.mjs";
import { discoverInstalledSkills, getNeuralAdvisory, matchSkillsDeterministic } from "./routing-test-kit.mjs";
import { readDemandSafe, redactSecrets, searchRemoteSkills } from "./skill-audit.mjs";
import {
  buildWorkstreamBlueprint,
  compileSubagentDispatchPlan,
  scanRepoSmells,
} from "./workstream-planner.mjs";

export async function runUnifiedHarness({
  demandFile = "",
  useStdin = false,
  cwd = process.cwd(),
  homeDir = os.homedir(),
  model = "auto",
  noTaste = false,
  remoteSearchQuery = "",
  captureStateFile = "",
  hideAgentDocs = false,
  stripAiTrailers = false,
} = {}) {
  const rawDemand = readDemandSafe({ demandFile, useStdin });
  const redactedDemand = redactSecrets(rawDemand);

  const constraints = extractUserConstraints(redactedDemand);
  let constraintBaseline = null;
  if (captureStateFile) {
    constraintBaseline = captureBaselineSnapshot(cwd, constraints);
    fs.mkdirSync(path.dirname(path.resolve(captureStateFile)), { recursive: true });
    fs.writeFileSync(path.resolve(captureStateFile), JSON.stringify(constraintBaseline, null, 2), "utf8");
  }

  const installedSkills = discoverInstalledSkills({ homeDir, cwd });
  const trustedSkills = installedSkills.filter((s) => !s.untrustedProjectSkill);
  const untrustedProjectSkills = installedSkills.filter((s) => s.untrustedProjectSkill);

  const routing = matchSkillsDeterministic(redactedDemand, trustedSkills);
  const neuralAdvisory = getNeuralAdvisory(redactedDemand, {
    selectedSkills: routing.selected,
    constraints,
  });

  const craft = buildAntiSlopAndMasteryContract({
    demandText: redactedDemand,
    availableSkills: trustedSkills,
    noTaste,
  });
  const craftCatalog = matchCraftCatalog(redactedDemand, trustedSkills);
  const media = buildMediaPipeline({
    demandText: redactedDemand,
    availableSkills: trustedSkills,
  });

  const modelProfile = inferModelProfile(model);
  const hostRuntime = detectHostRuntime(process.env, cwd);
  const blueprint = buildWorkstreamBlueprint({
    demandText: redactedDemand,
    skills: routing.selected.length > 0 ? routing.selected : trustedSkills,
  });
  const subagentPlan = compileSubagentDispatchPlan({
    workstreamBlueprint: blueprint,
    modelProfile,
  });
  const smells = scanRepoSmells(cwd);
  const gitHygiene = cleanGitAudit(cwd, { hideAgentDocs, stripAiTrailers });

  const modelAdapter = compileModelPromptAdapter(modelProfile, {
    goal: redactedDemand,
    contextItems: [
      ...routing.selected.map((s) => `Skill: ${s.name} (${s.path})`),
      ...smells.map((sm) => `Repo Smell [${sm.code}]: ${sm.file}`),
    ],
    positiveRecipe: [...craft.frontendRecipe, ...craft.backendRecipe, ...media.avSyncGate.waveOrder].slice(0, 6),
    hardGates: [...craft.securityDisciplineGates, ...constraints.verbatimClauses.map((c) => `Keep: ${c}`)].slice(0, 5),
  });

  let remoteSearch = null;
  if (remoteSearchQuery) {
    remoteSearch = await searchRemoteSkills(remoteSearchQuery, { localSkills: trustedSkills });
  }

  return {
    version: "7.01.020127",
    redactedDemand,
    hostRuntime,
    modelProfile,
    constraints,
    constraintBaseline,
    routing,
    untrustedProjectSkills,
    neuralAdvisory,
    craft,
    craftCatalog,
    media,
    blueprint,
    subagentPlan,
    smells,
    gitHygiene,
    modelAdapter,
    remoteSearch,
  };
}

function parseCli(argv) {
  const opts = {
    demandFile: "",
    useStdin: false,
    cwd: process.cwd(),
    model: "auto",
    noTaste: false,
    remoteSearchQuery: "",
    captureStateFile: "",
    hideAgentDocs: false,
    stripAiTrailers: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--demand-file" && i + 1 < argv.length) opts.demandFile = argv[++i];
    else if (arg === "--demand-stdin") opts.useStdin = true;
    else if (arg === "--cwd" && i + 1 < argv.length) opts.cwd = argv[++i];
    else if (arg === "--model" && i + 1 < argv.length) opts.model = argv[++i];
    else if (arg === "--no-taste") opts.noTaste = true;
    else if (arg === "--search" && i + 1 < argv.length) opts.remoteSearchQuery = argv[++i];
    else if (arg === "--capture-constraints" && i + 1 < argv.length) opts.captureStateFile = argv[++i];
    else if (arg === "--hide-agent-docs") opts.hideAgentDocs = true;
    else if (arg === "--strip-ai-trailers") opts.stripAiTrailers = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
  }
  return opts;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  (async () => {
    const opts = parseCli(process.argv.slice(2));
    if (opts.help) {
      console.log(
        [
          "Usage: node scripts/skill-harnesser.mjs --demand-file <txt> [options]",
          "  --demand-file <path>           Prompt written via host file tool (safe from shell expansion)",
          "  --demand-stdin                 Read prompt from piped stdin",
          "  --cwd <dir>                    Target workspace directory",
          "  --model <name>                 Model hint (auto, claude-opus-4-6, o4-mini, gemini-3-pro, etc.)",
          "  --capture-constraints <file>   Snapshot baseSha & constraints for post-edit verification",
          "  --search <query>               Opt-in GitHub skill search (>=200 stars, query words disclosed)",
          "  --no-taste                     Disable anti-slop UI recipes",
          "  --hide-agent-docs              Opt-in clean-git check for CLAUDE.md/AGENTS.md",
          "  --strip-ai-trailers            Opt-in clean-git check for Co-Authored-By trailers",
          "  --json                         Emit full structured decision JSON",
        ].join("\n")
      );
      return;
    }

    const res = await runUnifiedHarness(opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    console.log(
      `Skill Harnesser ${res.version} | Host: ${res.hostRuntime.host} | Model: ${res.modelProfile.modelFamily} (${res.modelProfile.profile}) | Advisory: ${res.neuralAdvisory.gearLabel || res.neuralAdvisory.mode}`
    );
    if (res.routing.selected.length > 0) {
      console.log("Matched Skills:", res.routing.selected.map((s) => `${s.name} (${s.score})`).join(", "));
    } else {
      console.log("Matched Skills: none");
    }
    if (res.untrustedProjectSkills.length > 0) {
      console.log(
        `Untrusted Repo Skills (Approval Required Before Use): ${res.untrustedProjectSkills.map((s) => s.name).join(", ")}`
      );
    }
    if (res.constraints.verbatimClauses.length > 0) {
      console.log("User Constraints:", res.constraints.verbatimClauses.join(" | "));
    }
    if (res.subagentPlan.enabled) {
      console.log(
        "Dispatch Waves:",
        res.subagentPlan.dispatchWaves.map((w) => `[${w.join(", ")}]`).join(" -> ")
      );
    }
    if (res.smells.length > 0) {
      console.log("Repo Smells:", res.smells.map((s) => `[${s.code}] ${s.file}`).join(", "));
    }
    if (!res.gitHygiene.clean) {
      console.log("Git Leaks:", res.gitHygiene.leaks.map((l) => `${l.kind}:${l.path}`).join(", "));
    }
    if (res.neuralAdvisory.specClashes?.length > 0) {
      console.log("Pre-Mortem Clashes:", res.neuralAdvisory.specClashes.map((c) => `[${c.severity}] ${c.resolution}`).join(" | "));
    }
    if (res.neuralAdvisory.reasoningTrace?.steps?.length > 0) {
      console.log("Reasoning Trace:", res.neuralAdvisory.reasoningTrace.steps.join(" -> "));
    }
    if (res.craft.creativeBrief?.remixIdeas?.length > 0) {
      console.log(`Creative Direction (${res.craft.creativeBrief.name}): ${res.craft.creativeBrief.remixIdeas[0]}`);
    }
    if (res.modelAdapter?.compiledPrompt) {
      console.log("\n### Model Prompt Adapter");
      console.log(res.modelAdapter.compiledPrompt);
    }
  })().catch((err) => {
    console.error(`Error: ${redactSecrets(err.message)}`);
    process.exit(1);
  });
}
