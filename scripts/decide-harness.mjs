#!/usr/bin/env node
/**
 * Unified V7 Residual Neural Harness Decision Engine for skill-harnesser.
 * Combines host runtime adaptation, split binary semantic caching, 256-dim multi-field
 * retrieval, phrase-level negative-trigger exclusion, 40->96->64 (+skip) residual
 * 4-head neural net + 16->32->16 candidate cross-encoder + 2-hop synergy graph walk,
 * resolution, cross-reference synergy, and quality critic verification.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  buildVocabulary,
  compileQuerySpec,
  correctTokenTypos,
  decodeHumanDemand,
  detectWorkspaceSignals,
  expandConcepts,
  extractBodyMetadata,
  loadEcosystemWithCacheAsync,
  parseFrontmatterAndBody,
  scoreEntry,
  scoreEntryNumeric,
} from "./discover-skills.mjs";
import { buildAntiSlopAndMasteryContract } from "./anti-slop-guard.mjs";
import { auditSkillQuality, materializeRemoteCache, searchRemoteSkills, vetRemoteSkill } from "./fetch-remote-skill.mjs";
import { cleanGitAudit } from "./git-hygiene-guard.mjs";
import { buildMediaPipeline } from "./media-units.mjs";
import { compileModelPromptAdapter, inferModelProfile } from "./model-profiles.mjs";
import {
  EMBED_DIM,
  NeuralBrain,
  computeNegativeTriggerPenalty,
  computeTeamSynergyBoost,
  cosineSimilarity,
  embedSkillMultiField,
  embedText,
  extractCandidateFeatures,
  extractDemandFeatures,
  getCandidateSynergyPotential,
} from "./neural-brain.mjs";
import { detectHostRuntime } from "./runtime-adapter.mjs";
import { sliceSkillContext } from "./context-slicer.mjs";
import { compileSubagentDispatchPlan, REQUIRED_SUBAGENT_RETURN_CONTRACT } from "./subagent-orchestrator.mjs";
import {
  extractProtectedInvariants,
  probeLocalBinaries,
  runThinkingEngine,
  triageStackTraceAndVibe,
} from "./thinking-engine.mjs";
import { trainBrainFromCorpus } from "./train-brain.mjs";
import {
  assessProjectComplexity,
  buildWorkstreamBlueprint,
  completeCheckpointWave,
  loadCheckpoint,
  resolveCheckpointPath,
  saveCheckpoint,
} from "./workstream-planner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.dirname(__dirname);

const brainCacheByPath = new Map();
function getBrain(weightsPath = null) {
  const key = weightsPath && fs.existsSync(weightsPath) ? path.resolve(weightsPath) : "__default__";
  if (!brainCacheByPath.has(key)) {
    if (brainCacheByPath.size >= 16) brainCacheByPath.clear();
    const customWeights = key !== "__default__" ? NeuralBrain.loadWeightsFromDisk(key) : null;
    brainCacheByPath.set(key, new NeuralBrain(customWeights));
  }
  return brainCacheByPath.get(key);
}

let cachedCraftCatalog = null;
function getCraftCatalog() {
  if (!cachedCraftCatalog) {
    const p = path.join(SKILL_DIR, "data", "craft-catalog.json");
    if (fs.existsSync(p)) {
      try {
        cachedCraftCatalog = JSON.parse(fs.readFileSync(p, "utf8"));
      } catch {
        cachedCraftCatalog = { pillars: [], items: [] };
      }
    } else {
      cachedCraftCatalog = { pillars: [], items: [] };
    }
  }
  return cachedCraftCatalog;
}

const CRAFT_TRIGGER_GATE_RE =
  /\b(website|webpage|landing|portfolio|frontend|ui|ux|design|redesign|polish|cool|awesome|stunning|sleek|modern|slop|unslop|impeccable|shadcn|canvas|liquid|glass|glassmorphism|looseleaf|hand-drawn|gsap|motion|animation|animated|tegaki|handwriting|calligraphy|hairline|isometric|ascii|doodle|css-doodle|spectral|pigment|paint|glsl|shader|shaders|raymarching|texture|maptoposter|poster|threejs|three|3d|pixelcore|pixel|sprite|anatomy|cutaway|cloud-lab|clouds|volumetric|sky|dimensional|cbse|ncert|icse|school|homework|assignment|investigatory|practical\s+file|lab\s+manual|art[\s-]integrated|project[\s-]file|chart[\s-]paper|science\s+exhibition|science\s+fair|exhibition\s+poster|school\s+poster|viva|acknowledgement|bibliography|scrapbook|mind[\s-]?map|infographic|ppt|pptx|slides?|slide\s+deck|presentation|working\s+model|static\s+model|science\s+model|school\s+model|placard|bulletin\s+board|front[\s-]page|cover[\s-]page|printable|workbook)\b/i;

function matchCraftCatalog(demandText, facets, activeSkills = []) {
  const hay = `${demandText || ""} ${(facets || []).join(" ")}`.toLowerCase();
  if (!CRAFT_TRIGGER_GATE_RE.test(hay)) return [];
  const catalog = getCraftCatalog();
  if (!catalog.items?.length) return [];

  const installedSet = new Set(activeSkills.map((s) => s.nameLower || s.name.toLowerCase()));
  const scored = [];
  for (let i = 0; i < catalog.items.length; i += 1) {
    const item = catalog.items[i];
    let score = 0;
    const matchedTriggers = [];
    for (let t = 0; t < item.triggers.length; t += 1) {
      const trig = item.triggers[t];
      const hit = trig.length <= 3 ? new RegExp(`(^|[^a-z0-9])${trig}([^a-z0-9]|$)`).test(hay) : hay.includes(trig);
      if (hit) {
        score += trig === item.id || trig === item.name.toLowerCase() ? 15 : 3;
        matchedTriggers.push(trig);
      }
    }
    if (score <= 0) continue;
    const installed = (item.skillNames || []).filter((n) => installedSet.has(n));
    scored.push({
      id: item.id,
      pillar: item.pillar,
      name: item.name,
      kind: item.kind,
      url: item.url,
      installedSkills: installed,
      usageHint: item.usageHint,
      summary: item.summary,
      score,
      matchedTriggers,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  // Balance up to 2 picks per pillar so broad prompts cover Taste + UI + Motion + Texture + Worlds
  const perPillar = new Map();
  const picked = [];
  for (let i = 0; i < scored.length; i += 1) {
    const item = scored[i];
    const count = perPillar.get(item.pillar) || 0;
    if (count >= 2 && item.score < 15) continue;
    perPillar.set(item.pillar, count + 1);
    picked.push(item);
    if (picked.length >= 6) break;
  }
  return picked;
}

const MUTEX_SLOTS = {
  brainstorming: { slot: "framing", phase: 1 },
  grilling: { slot: "framing", phase: 1 },
  "grill-me": { slot: "framing", phase: 1 },
  "grill-with-docs": { slot: "framing", phase: 1 },
  "intent-driven-development": { slot: "framing", phase: 1 },
  wayfinder: { slot: "framing", phase: 1 },
  "writing-plans": { slot: "planning", phase: 1 },
  "to-spec": { slot: "planning", phase: 1 },
  "to-tickets": { slot: "planning", phase: 1 },
  "systematic-debugging": { slot: "debugging", phase: 2 },
  "diagnosing-bugs": { slot: "debugging", phase: 2 },
  tdd: { slot: "tdd", phase: 2 },
  "test-driven-development": { slot: "tdd", phase: 2 },
  "tdd-workflow": { slot: "tdd", phase: 2 },
  "code-review": { slot: "review", phase: 3 },
  "requesting-code-review": { slot: "review", phase: 3 },
  "security-review": { slot: "security", phase: 3 },
  "verification-before-completion": { slot: "verification", phase: 3 },
  "verification-loop": { slot: "verification", phase: 3 },
  "production-audit": { slot: "audit", phase: 3 },
  "hairline-adopt": { slot: "hairline", phase: 2 },
  "hairline-create": { slot: "hairline", phase: 2 },
  "dimensional-drawing": { slot: "dimensional-drawing", phase: 2 },
  "dimensional-drawing-motion": { slot: "dimensional-drawing", phase: 2 },
  "liquid-glass": { slot: "liquid-glass", phase: 2 },
  "liquid-glass-design": { slot: "liquid-glass", phase: 2 },
  "web-design-guidelines": { slot: "ui-audit", phase: 3 },
  "react-view-transitions": { slot: "view-transitions", phase: 2 },
  "composition-patterns": { slot: "react-composition", phase: 2 },
};

const CRAFT_PILLAR_BY_SKILL = {
  unslop: "taste",
  impeccable: "taste",
  "frontend-design-direction": "taste",
  "make-interfaces-feel-better": "taste",
  "brand-discovery": "taste",
  "dimensional-drawing": "taste",
  "dimensional-drawing-motion": "taste",
  shadcn: "ui",
  "composition-patterns": "ui",
  "canvas-ui": "ui",
  "liquid-glass": "ui",
  looseleaf: "ui",
  "a11y-architect": "ui",
  "frontend-a11y": "ui",
  gsap: "motion",
  "react-view-transitions": "motion",
  tegaki: "motion",
  "hairline-adopt": "motion",
  "hairline-create": "motion",
  "ascii-rest": "motion",
  "motion-foundations": "motion",
  "motion-patterns": "motion",
  "motion-advanced": "motion",
  "css-doodle": "texture",
  "spectral-js": "texture",
  "glsl-studies": "texture",
  maptoposter: "texture",
  threejs: "worlds",
  pixelcore: "worlds",
  anatomy: "worlds",
  "cloud-lab": "worlds",
  "cbse-project-file": "projects",
  "school-project-slides": "projects",
  "poster-chart-maker": "projects",
  "project-model-blueprint": "projects",
};

const TIER_RELIABILITY_BONUS = {
  workspace: 4,
  global: 2.5,
  plugin: 1,
  builtin: 0.5,
  remote: 0,
};

const TIER_RELIABILITY_NORM = {
  workspace: 1.0,
  global: 0.8,
  plugin: 0.55,
  builtin: 0.45,
  remote: 0.35,
};

const PLATFORM_LOCKED_PREFIXES = [
  "android",
  "angular",
  "arkts",
  "astro",
  "bengali",
  "bigquery",
  "clinical",
  "cpp",
  "csharp",
  "dart",
  "defi",
  "django",
  "dotnet",
  "evm",
  "fastapi",
  "firebase",
  "flutter",
  "fsharp",
  "gcp",
  "gdscript",
  "godot",
  "golang",
  "harmonyos",
  "healthcare",
  "ios",
  "java",
  "kotlin",
  "laravel",
  "mongodb",
  "netlify",
  "nextjs",
  "nuxt",
  "perl",
  "php",
  "postgres",
  "python",
  "pytorch",
  "quarkus",
  "rails",
  "ruby",
  "rust",
  "solidity",
  "springboot",
  "supabase",
  "swift",
  "tensorflow",
  "unity",
  "vercel",
  "vue",
  "xcode",
  "yoruba",
];

const NICHE_DOMAIN_TRAP_TOKENS = [
  "llm",
  "trading",
  "prediction",
  "defi",
  "evm",
  "bounty",
  "sinch",
  "tolstoy",
  "wixel",
  "zapier",
  "whywontai",
  "genomics",
  "chemistry",
  "pdb",
  "alphafold",
  "messages",
  "gateguard",
  "click-path",
  "automation-audit",
  "base44",
  "genie",
  "pytorch",
  "tensorflow",
  "mailtrap",
];

const NICHE_SUBSTRING_TRAPS = ["click-path", "automation-audit", "llm-trading", "master-agreement", "agreement-generator"];

const PLATFORM_LOCKED_PREFIX_SET = new Set(PLATFORM_LOCKED_PREFIXES);
const NICHE_DOMAIN_TRAP_SET = new Set(NICHE_DOMAIN_TRAP_TOKENS);
const COMPETING_WEB_FRAMEWORKS = ["vue", "nuxt", "angular", "svelte", "astro", "flutter"];
const MOBILE_ONLY_TERMS = ["react-native", "expo", "flutter", "swift", "kotlin", "android", "ios", "xcode", "harmonyos"];
const MOBILE_ONLY_SET = new Set(MOBILE_ONLY_TERMS);

const PLATFORM_LOCKED_PLUGINS = new Set([
  "plugin:vercel-plugin",
  "plugin:netlify",
  "plugin:firebase",
  "plugin:cloudflare",
  "plugin:flutter",
  "plugin:android-cli-plugin",
  "plugin:unity",
  "plugin:sinch",
  "plugin:auth0",
  "plugin:tolstoy",
  "plugin:wixel",
  "plugin:whywontai",
  "plugin:zapier",
  "plugin:n8n-skills",
  "plugin:obsidian",
  "plugin:subframe",
  "plugin:meshy",
  "plugin:chemistry",
  "plugin:genomics",
  "plugin:structural-biology",
  "plugin:scientific-literature",
]);

const wordReFor = (w) => new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`, "i");
const WEB_FOCUSED_RE = /\b(website|webpage|frontend|web|landing)\b/i;
const MOBILE_ONLY_RES = MOBILE_ONLY_TERMS.map(wordReFor);
const COMPETING_WEB_RES = COMPETING_WEB_FRAMEWORKS.map(wordReFor);
const PLATFORM_PREFIX_MATCHERS = PLATFORM_LOCKED_PREFIXES.map((p) => [p, wordReFor(p)]);
const NICHE_TRAP_MATCHERS = NICHE_DOMAIN_TRAP_TOKENS.map((n) => [n, wordReFor(n)]);
const PLATFORM_PLUGIN_MATCHERS = Array.from(PLATFORM_LOCKED_PLUGINS).map((plug) => [
  plug,
  wordReFor(plug.replace(/^plugin:/, "").replace(/-plugin$/, "")),
]);

const GENERIC_FACET_WORDS = new Set([
  "bug",
  "bugs",
  "fix",
  "help",
  "best",
  "app",
  "code",
  "test",
  "tests",
  "verify",
  "verification",
  "check",
  "audit",
  "review",
  "slow",
  "fast",
  "safe",
  "flaky",
  "debug",
  "debugging",
  "diagnose",
  "security",
  "auth",
  "latency",
  "error",
  "crash",
  "workflow",
  "retries",
  "retry",
  "build",
  "issue",
  "direction",
  "aesthetic",
  "polish",
  "interface",
  "typography",
  "accessibility",
  "spring",
  "animation",
  "checkout",
  "billing",
  "payment",
  "order",
  "cart",
  "login",
  "logout",
  "portfolio",
  "website",
  "dashboard",
  "landing",
  "write",
  "create",
  "make",
  "add",
  "using",
  "file",
  "line",
  "component",
  "form",
  "mode",
  "toggle",
  "taking",
  "minutes",
  "without",
  "breaking",
  "summarize",
  "summary",
  "script",
  "parsing",
  "throwing",
  "clean",
  "cleanly",
  "messy",
]);

function computeCandidateAnchorRatio(facet, skill) {
  const tokens = (facet || "")
    .toLowerCase()
    .split(/[\s,/]+/)
    .filter((t) => t.length >= 3 && !GENERIC_FACET_WORDS.has(t));
  if (tokens.length === 0) return 1;
  const hay = `${skill.nameLower || skill.name} ${skill.descLower || skill.description || ""} ${(skill.headings || []).join(" ")}`.toLowerCase();
  let hits = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    if (hay.includes(tokens[i])) hits += 1;
  }
  return hits / tokens.length;
}

export function classifyFacetStrength(bestScore, anchorCoverage = 1) {
  if (bestScore >= 22 && (anchorCoverage >= 1 || bestScore >= 40)) return "STRONG";
  if (bestScore >= 12) return "WEAK";
  return "GAP";
}

function compilePlatformContext(hayLower) {
  const webFocused = WEB_FOCUSED_RE.test(hayLower);
  const mobileRequested = MOBILE_ONLY_RES.some((re) => re.test(hayLower));
  const hasCompetingWeb = COMPETING_WEB_RES.some((re) => re.test(hayLower));
  const allowedPrefixes = new Set();
  for (let i = 0; i < PLATFORM_PREFIX_MATCHERS.length; i += 1) {
    const [prefix, re] = PLATFORM_PREFIX_MATCHERS[i];
    if (re.test(hayLower)) allowedPrefixes.add(prefix);
  }
  const allowedNiche = new Set();
  for (let i = 0; i < NICHE_TRAP_MATCHERS.length; i += 1) {
    const [niche, re] = NICHE_TRAP_MATCHERS[i];
    if (re.test(hayLower)) allowedNiche.add(niche);
  }
  const allowedPlugins = new Set();
  for (let i = 0; i < PLATFORM_PLUGIN_MATCHERS.length; i += 1) {
    const [plug, re] = PLATFORM_PLUGIN_MATCHERS[i];
    if (re.test(hayLower)) allowedPlugins.add(plug);
  }
  return { webFocused, mobileRequested, hasCompetingWeb, allowedPrefixes, allowedNiche, allowedPlugins, rawHayLower: hayLower };
}

function unrequestedPlatformPenalty(entry, hayOrCtx) {
  const ctx = typeof hayOrCtx === "string" ? compilePlatformContext(hayOrCtx) : hayOrCtx;
  const nameLower = entry.nameLower ?? entry.name.toLowerCase();
  const nameTokens = entry.nameTokens ?? nameLower.split(/[-_]+/);
  const sourceLower = entry.sourceLower ?? (entry.source || "").toLowerCase();

  if (!ctx.mobileRequested) {
    if (nameLower.includes("react-native") || MOBILE_ONLY_SET.has(nameTokens[0])) {
      return 32;
    }
  }

  if (nameTokens[0] === "react" && !nameLower.startsWith("react-native")) {
    if (ctx.hasCompetingWeb) return 24;
  }

  if (
    (nameLower.startsWith("google-cloud-") || nameLower.startsWith("cloud-databases")) &&
    !/\b(gcp|google[\s-]cloud|gcloud|bigquery|alloydb|spanner|cloud[\s-]run)\b/i.test(ctx.rawHayLower || "")
  ) {
    return 32;
  }

  if (PLATFORM_LOCKED_PREFIX_SET.has(nameTokens[0]) && !ctx.allowedPrefixes.has(nameTokens[0])) {
    return 32;
  }
  for (let i = 0; i < nameTokens.length; i += 1) {
    if (NICHE_DOMAIN_TRAP_SET.has(nameTokens[i]) && !ctx.allowedNiche.has(nameTokens[i])) {
      return 28;
    }
  }
  for (let i = 0; i < NICHE_SUBSTRING_TRAPS.length; i += 1) {
    const sub = NICHE_SUBSTRING_TRAPS[i];
    if (nameLower.includes(sub) && !ctx.rawHayLower?.includes(sub)) {
      return 32;
    }
  }
  if (PLATFORM_LOCKED_PLUGINS.has(sourceLower) && !ctx.allowedPlugins.has(sourceLower)) {
    return 15;
  }
  return 0;
}

function computeAnchorCoverage(facet, skills) {
  const tokens = facet
    .toLowerCase()
    .split(/[\s,/]+/)
    .filter((t) => t.length >= 3 && !GENERIC_FACET_WORDS.has(t));
  if (tokens.length === 0 || skills.length === 0) {
    return { ratio: skills.length > 0 ? 1 : 0, missingAnchors: tokens };
  }
  const top = skills[0];
  const topHay = `${top.name} ${top.description || ""} ${(top.headings || []).join(" ")}`.toLowerCase();
  const missingAnchors = tokens.filter((t) => !topHay.includes(t));
  return {
    ratio: (tokens.length - missingAnchors.length) / tokens.length,
    missingAnchors,
  };
}

function inferSlotAndPhase(entry) {
  const key = entry.name.toLowerCase();
  if (MUTEX_SLOTS[key]) return MUTEX_SLOTS[key];
  if (/audit|verify|review|security|perimeter/.test(key)) {
    return { slot: `domain:${key}`, phase: 3 };
  }
  if (/plan|brainstorm|grill|onboarding|retrospective/.test(key)) {
    return { slot: `domain:${key}`, phase: 1 };
  }
  return { slot: `domain:${key}`, phase: 2 };
}

function hasFlakeOrPerfSignal(facets) {
  const joined = facets.join(" ").toLowerCase();
  return /\b(flak[ey]*|intermittent|race|slow|sluggish|latency|perf|performance|regression|timeout|hang)\b/.test(
    joined
  );
}

function isForeignToWorkspace(entry, suggestedExcludes) {
  if (!suggestedExcludes || suggestedExcludes.length === 0) return null;
  const rawDesc = entry.descLower ?? (entry.description || "").toLowerCase();
  const positiveDesc = rawDesc.replace(/\b(?:do\s+not|don't|never|avoid|not\s+for)\b[^.]*/gi, "");
  const hay = `${entry.nameLower ?? entry.name.toLowerCase()} ${positiveDesc} ${entry.sourceLower ?? (entry.source || "").toLowerCase()}`;
  for (const ex of suggestedExcludes) {
    const matched =
      ex.length <= 4
        ? new RegExp(`(^|[^a-z0-9])${ex}([^a-z0-9]|$)`, "i").test(hay)
        : hay.includes(ex);
    if (matched) return ex;
  }
  return null;
}

const UI_AUDIT_INTENT_RE =
  /\b(review|audit|check|inspect|guideline|guidelines|compliance|ux|accessibility|a11y|hydration|touch|overscroll|critique)\b/i;

export function selectOptimalHarness(candidates, opts = {}) {
  const facets = opts.facets || [];
  const maxCore = opts.maxCore || 4;
  const allowDualDebug = hasFlakeOrPerfSignal(facets);
  const allowUiAuditCore = UI_AUDIT_INTENT_RE.test(`${opts.demandText || ""} ${facets.join(" ")}`);

  const enriched = candidates.map((c) => {
    const { slot, phase } = inferSlotAndPhase(c);
    const tierBonus = TIER_RELIABILITY_BONUS[c.tier] ?? 0;
    const neuralLift = (c.neuralRankScore || 0) * 5;
    return {
      ...c,
      slot,
      phase,
      baseUtility: c.score + tierBonus + neuralLift,
    };
  });

  const selected = [];
  const excluded = [];
  const userOnlyPrompts = [];
  const filledSlots = new Map();
  const filledCraftPillars = new Map();
  const coveredFacets = new Set();

  const pool = [...enriched];

  while (selected.length < maxCore && pool.length > 0) {
    let bestIdx = -1;
    let bestGain = -Infinity;

    for (let i = 0; i < pool.length; i += 1) {
      const cand = pool[i];
      const slotCount = filledSlots.get(cand.slot) || 0;
      const slotCap = cand.slot === "debugging" && allowDualDebug ? 2 : 1;

      if (slotCount >= slotCap) continue;
      if (cand.userOnly) continue;
      if (cand.slot === "ui-audit" && !allowUiAuditCore) continue;

      const candFacets = cand.coveredFacets && cand.coveredFacets.size > 0
        ? cand.coveredFacets
        : cand.facetIndex !== undefined
          ? [cand.facetIndex]
          : [];
      let hasUncoveredFacet = candFacets.length === 0;
      for (const fIdx of candFacets) {
        if (!coveredFacets.has(fIdx)) {
          hasUncoveredFacet = true;
          break;
        }
      }
      const facetMult =
        !hasUncoveredFacet && !(cand.slot === "debugging" && allowDualDebug)
          ? 0.45
          : 1.0;
      const pillar = CRAFT_PILLAR_BY_SKILL[cand.name.toLowerCase()] || null;
      const pillarCount = pillar ? filledCraftPillars.get(pillar) || 0 : 0;
      const pillarMult =
        cand.score >= 26
          ? 1.0
          : pillarCount === 0
            ? 1.0
            : pillarCount === 1
              ? 0.68
              : 0.42;
      let synergy = computeTeamSynergyBoost(selected, cand.name);
      for (const s of selected) {
        const refs = s.crossRefs || [];
        if (refs.some((r) => r.toLowerCase().endsWith(cand.name.toLowerCase()))) {
          synergy += 4.5;
        }
      }

      if (cand.baseUtility < 15 && cand.origin !== "remote" && !MUTEX_SLOTS[cand.name.toLowerCase()]) {
        continue;
      }

      const gain = cand.baseUtility * facetMult * pillarMult + synergy;
      if (gain > bestGain) {
        bestGain = gain;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    const [chosen] = pool.splice(bestIdx, 1);
    chosen.marginalUtility = Math.round(bestGain * 10) / 10;
    selected.push(chosen);
    filledSlots.set(chosen.slot, (filledSlots.get(chosen.slot) || 0) + 1);
    const chosenPillar = CRAFT_PILLAR_BY_SKILL[chosen.name.toLowerCase()] || null;
    if (chosenPillar) {
      filledCraftPillars.set(chosenPillar, (filledCraftPillars.get(chosenPillar) || 0) + 1);
    }
    if (chosen.coveredFacets && chosen.coveredFacets.size > 0) {
      for (const fIdx of chosen.coveredFacets) coveredFacets.add(fIdx);
    } else if (chosen.facetIndex !== undefined) {
      coveredFacets.add(chosen.facetIndex);
    }

    const slotCap = chosen.slot === "debugging" && allowDualDebug ? 2 : 1;
    if ((filledSlots.get(chosen.slot) || 0) >= slotCap) {
      for (let j = pool.length - 1; j >= 0; j -= 1) {
        if (pool[j].slot === chosen.slot) {
          const [dropped] = pool.splice(j, 1);
          excluded.push({
            name: dropped.name,
            source: dropped.source,
            path: dropped.path,
            reason: `Mutex conflict / redundant with higher-utility '${chosen.name}' in slot '${chosen.slot}'.`,
          });
        }
      }
    }
  }

  // Guarantee at least 1 relevant fallback core skill when pool is non-empty so users never hit an empty playbook
  if (selected.length === 0 && pool.length > 0) {
    let bestFbIdx = -1;
    let bestFbUtil = -Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      const c = pool[i];
      if (c.userOnly) continue;
      if (c.baseUtility > bestFbUtil) {
        bestFbUtil = c.baseUtility;
        bestFbIdx = i;
      }
    }
    if (bestFbIdx !== -1) {
      const [fb] = pool.splice(bestFbIdx, 1);
      fb.marginalUtility = Math.round(bestFbUtil * 10) / 10;
      fb.fallbackSelected = true;
      selected.push(fb);
    }
  }

  const conditional = [];
  for (const rem of pool) {
    if (rem.userOnly) {
      userOnlyPrompts.push({
        name: rem.name,
        command: `/${rem.name}`,
        source: rem.source,
        path: rem.path,
        description: rem.description,
      });
    } else if (rem.score >= 14) {
      conditional.push({
        name: rem.name,
        source: rem.source,
        path: rem.path,
        origin: rem.origin || "local",
        score: rem.score,
        trigger: rem.description || `Triggered for facet '${facets[rem.facetIndex] || ""}'`,
      });
    }
  }

  selected.sort((a, b) => a.phase - b.phase || b.marginalUtility - a.marginalUtility);

  return {
    core: selected,
    conditional: conditional.slice(0, 6),
    excluded,
    userOnlyPrompts,
  };
}

const MEDIA_GATE_RE =
  /\b(video|reel|clip|mp4|webm|remotion|ffmpeg|audio|voice|voiceover|narration|tts|speech|music|sfx|sound|beat[- ]sync|ducking|lufs|loudness|podcast|wav|mp3|aac|volume|visual|shader|glsl|threejs|3d|pixelcore|poster|slide|colour[- ]grade|color[- ]grade|motion[- ]graphics|camera[- ]motion|subtitle|caption|fps|1080p|4k|thumbnail|canva|kling|invideo)\b/i;

const GUARD_SURFACE_GATE_RE =
  /(?:\b(?:ui|ux|frontend|website|site|webpage|landing|dashboard|portfolio|page|component|modal|form|slide|slides|poster|readme|docs|app|saas|react|nextjs|vue|css|tailwind|api|backend|server|express|fastify|hono|database|postgres|prisma|sql|sqli|ssrf|xss|csrf|idor|rce|injection|sanitize|svg|upload|redirect|webhook|stripe|auth|oauth|jwt|rbac|secret|key|token|cors|drop|truncate|reset)\b|(?:^|[^a-z0-9])\.env(?:\.[a-z0-9._-]+)?\b|[a-z0-9]+(?:_[a-z0-9]+)*_(?:key|secret|token|password|url|credential|pass)(?:_[a-z0-9]+)?\b|\b(?:secret|private|api|access|service_role|database|postgres|supabase|openai|stripe|jwt)[_-]?(?:key|secret|token|url|password)\b)/i;

const GIT_HYGIENE_GATE_RE =
  /\b(commit|push|git|pr|branch|finish|merge|implementation_plan|walkthrough|deploy)\b/i;

function resolveCacheDir(opts = {}) {
  if (opts.cacheDir) return path.resolve(opts.cacheDir);
  if (opts.homeDir) return path.join(path.resolve(opts.homeDir), ".cache", "skill-harnesser");
  return path.join(SKILL_DIR, ".cache");
}

function resolveUserOutcomesPath(cacheDir, userId = "") {
  if (!userId) return path.join(cacheDir, "outcomes.jsonl");
  const h = crypto.createHash("sha256").update(String(userId)).digest("hex").slice(0, 12);
  return path.join(cacheDir, "users", h, "outcomes.jsonl");
}

function resolveUserWeightsPath(cacheDir, userId = "") {
  if (!userId) return null;
  const h = crypto.createHash("sha256").update(String(userId)).digest("hex").slice(0, 12);
  return path.join(cacheDir, "users", h, "brain-weights.json");
}

function computeDemandSurfaceSignals({
  rawDemandText,
  demandAnalysis,
  facets,
  workspaceSignals,
  facetCoverage,
  matchedRules,
  matchedAgents,
  negativeExcludedCount,
  remoteEnabled,
  remoteRateLimited,
  modelProfile,
  hostRuntime,
  topNeuralSims,
  preInvariants,
  preVibeTriage,
  complexity,
  needsMedia,
}) {
  const text = (rawDemandText || facets.join(" ")).toLowerCase();
  const craftMatches = (text.match(/\b(best|cool|super|sick|awesome|stunning|premium|beautiful|clean|polished|modern|pro|level|grade|smooth|fast|creative|creativity|peak|cinematic|trendy|viral|studio|editorial|bold|dynamic|electric|hype|grind|kinetic|aesthetic)\b/g) || []).length;
  const bugMatches = (text.match(/\b(bug|crash|error|broken|fail|fails|failing|flaky|weird|slow|timeout|hang|issue|regression|login)\b/g) || []).length;
  const urgencyMatches = (text.match(/\b(asap|urgent|prod|production|outage|down|critical|immediately|emergency)\b/g) || []).length;

  const isFog = demandAnalysis?.clarity === "HIGH_FOG";
  const isPartial = demandAnalysis?.clarity === "PARTIAL";
  const fogDensity = isFog ? 0.85 : isPartial ? 0.45 : 0.08;

  const authSecurityRisk = /\b(auth|login|oauth|jwt|token|session|password|secret|rbac|security|xss|csrf|ssrf)\b/.test(text) ? 0.75 : 0.0;
  const paymentBillingRisk = /\b(payment|checkout|stripe|billing|invoice|refund|subscription|wallet|price)\b/.test(text) ? 0.7 : 0.0;
  const dbDataLossRisk = /\b(database|postgres|mysql|sqlite|sql|migration|schema|drop|delete|backup|prisma|drizzle)\b/.test(text) ? 0.65 : 0.0;
  const prodDeployRisk = /\b(deploy|production|release|prod|ci|cd|kubernetes|docker|cloudflare|vercel)\b/.test(text) ? 0.7 : 0.0;

  const webUiSurface = /\b(website|web|frontend|ui|ux|landing|portfolio|react|css|animation|animations|motion|design|dashboard|video|reel|reels|short|shorts|tiktok|edit|edits|editing|montage|remotion|ffmpeg|caption|captions|transition|transitions|beat|music|colour|color|grading|pacing|camera|kinetic)\b/.test(text) ? 0.9 : 0.0;
  const backendApiSurface = /\b(api|backend|server|endpoint|worker|queue|temporal|workflow|webhook|microservice|database)\b/.test(text) ? 0.8 : 0.0;
  const archRefactorSurface = /\b(architect|architecture|refactor|modular|clean|scale|monorepo|decouple|simplify)\b/.test(text) ? 0.7 : 0.0;
  const mobileSurface = /\b(mobile|ios|android|flutter|swift|kotlin|react-native|expo)\b/.test(text) ? 0.85 : 0.0;

  const domainCount = demandAnalysis?.domainTokens?.length ?? facets.join(" ").split(/\s+/).filter(Boolean).length;
  const rawTokenCount = Math.max(1, text.split(/\s+/).filter(Boolean).length);
  const typoCount = demandAnalysis?.typoCorrections?.length ?? 0;

  const top1Score = facetCoverage.reduce((m, f) => Math.max(m, f.bestLocalScore || 0), 0);
  const top1Neural = topNeuralSims[0] || 0;
  const top2Neural = topNeuralSims[1] || 0;
  const minAnchor = facetCoverage.length
    ? facetCoverage.reduce((m, f) => Math.min(m, f.anchorRatio ?? 1), 1)
    : 1;
  const gapCount = facetCoverage.filter((f) => f.needsRemote).length;

  return {
    fogDensity,
    craftDensity: Math.min(1, craftMatches * 0.35),
    bugDensity: Math.min(1, bugMatches * 0.3),
    urgencyDensity: Math.min(1, urgencyMatches * 0.35),
    authSecurityRisk,
    paymentBillingRisk,
    dbDataLossRisk,
    prodDeployRisk,
    webUiSurface,
    backendApiSurface,
    archRefactorSurface,
    mobileSurface,
    domainTokenCountNorm: Math.min(1, domainCount / 8),
    typoRatio: Math.min(1, typoCount / rawTokenCount),
    workspaceTagCountNorm: Math.min(1, (workspaceSignals.detectedTags?.length || 0) / 5),
    hasRepoMarkers: workspaceSignals.detectedTags?.length > 0 ? 1 : 0,
    top1NeuralSim: top1Neural,
    top1LexicalNorm: Math.min(1, top1Score / 35),
    top2Margin: Math.max(0, top1Neural - top2Neural),
    anchorCoverageMin: minAnchor,
    gapFacetRatio: facetCoverage.length ? gapCount / facetCoverage.length : 0,
    negativeTriggerHitRate: Math.min(1, negativeExcludedCount / 5),
    matchedRulesNorm: Math.min(1, matchedRules.size / 4),
    matchedAgentsNorm: Math.min(1, matchedAgents.size / 4),
    remoteEnabled: Boolean(remoteEnabled),
    remoteRateLimited: Boolean(remoteRateLimited),
    modelProfile: modelProfile.profile,
    hasShell: hostRuntime.hasShell,
    hasSubagents: hostRuntime.hasSubagents && modelProfile.useSubagents,
    hasMarketplace: hostRuntime.hasMarketplaceTool,
    protectedInvariantsNorm: Math.min(1, (preInvariants?.protectedTerms?.length || 0) / 4),
    panicScopeLock: preVibeTriage?.scopeLock ? 1 : 0,
    mediaPipelineDensity: needsMedia ? 0.9 : 0,
    vibeReferenceCountNorm: Math.min(1, (preVibeTriage?.vibeReferences?.length || 0) / 3),
    complexityScoreNorm: Math.min(1, (complexity?.complexityScore || 0) / 10),
    activeClusterCountNorm: Math.min(1, (complexity?.activeClusters?.length || 0) / 6),
    facetCountNorm: Math.min(1, (facets?.length || 0) / 6),
    irreversibleDoorRisk: /\b(drop\s+table|drop\s+column|delete\s+all|truncate|force[- ]reset|migrate\s+auth|production\s+deploy)\b/i.test(text) ? 0.85 : dbDataLossRisk * 0.4,
  };
}

let VOCAB_ECOSYSTEM_CACHE = { skillsRef: null, len: -1, vocab: null };
function getEcosystemVocab(ecosystem) {
  if (
    VOCAB_ECOSYSTEM_CACHE.skillsRef === ecosystem.skills &&
    VOCAB_ECOSYSTEM_CACHE.len === ecosystem.skills.length
  ) {
    return VOCAB_ECOSYSTEM_CACHE.vocab;
  }
  const vocab = buildVocabulary([...ecosystem.skills, ...ecosystem.rules, ...ecosystem.agents]);
  VOCAB_ECOSYSTEM_CACHE = { skillsRef: ecosystem.skills, len: ecosystem.skills.length, vocab };
  return vocab;
}

export async function decideHarness(facetsInput, opts = {}) {
  const tStart = performance.now();
  const cwd = path.resolve(opts.cwd || process.cwd());
  const hostRuntime = detectHostRuntime(process.env, cwd, {
    noShell: opts.noShell,
    noSubagents: opts.noSubagents,
    host: opts.host,
  });
  const effectiveNoSubagents = Boolean(opts.noSubagents || !hostRuntime.hasSubagents);
  const modelProfile = inferModelProfile(opts.model, {
    profile: opts.profile,
    contextK: opts.contextK,
    noSubagents: effectiveNoSubagents,
  });
  const maxCore = opts.maxCore || modelProfile.maxCore;
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const cacheDir = resolveCacheDir(opts);

  const workspaceSignals = detectWorkspaceSignals(cwd);
  const ecosystem = await loadEcosystemWithCacheAsync(cwd, {
    homeDir: opts.homeDir,
    cacheDir,
    noCache: opts.noCache,
    embedder: embedSkillMultiField,
    embedDim: EMBED_DIM,
    populateVecMap: false,
  });

  const foreignExcluded = [];
  const activeSkills = [];
  for (const s of ecosystem.skills) {
    const foreignTag = isForeignToWorkspace(s, workspaceSignals.suggestedExcludes);
    if (foreignTag) {
      foreignExcluded.push({
        name: s.name,
        source: s.source,
        path: s.path,
        reason: `Foreign stack '${foreignTag}' auto-excluded by workspace detection.`,
      });
    } else {
      activeSkills.push(s);
    }
  }

  const vocab = getEcosystemVocab(ecosystem);
  const rawFacets = Array.isArray(facetsInput)
    ? facetsInput.filter((f) => typeof f === "string" && f.trim()).map((f) => f.trim().slice(0, 300))
    : [];
  const rawInputDemand = typeof opts.demand === "string" ? opts.demand.slice(0, 8000) : "";
  const preInvariants = rawInputDemand ? extractProtectedInvariants(rawInputDemand) : { protectedTerms: [], strippedPositiveText: "", regressionGuards: [] };
  const preVibeTriage = rawInputDemand ? triageStackTraceAndVibe(rawInputDemand) : { hasStackTrace: false, isPanicLoop: false, scopeLock: false, errorClasses: [], vibeReferences: [], expandedFacets: [], vibePolishDefaults: [] };

  let demandAnalysis = null;
  let facets = rawFacets;
  if (rawInputDemand) {
    const decodeInput =
      preInvariants.protectedTerms.length > 0 && preInvariants.strippedPositiveText
        ? preInvariants.strippedPositiveText
        : rawInputDemand;
    demandAnalysis = decodeHumanDemand(decodeInput, vocab, workspaceSignals.detectedTags);
    facets = [...demandAnalysis.facets];
    for (const vf of preVibeTriage.expandedFacets) {
      if (facets.length < 6 && !facets.some((f) => f.includes(vf))) facets.push(vf);
    }
    demandAnalysis.facets = facets;
  } else {
    facets = facets.map((f) => correctTokenTypos(f.split(/[\s,/]+/), vocab).corrected.join(" "));
  }

  const rawDemandText = rawInputDemand || facets.join(" ");
  const complexity = assessProjectComplexity({
    facets,
    demandText: rawDemandText,
    workspaceSignals,
  });
  const needsMedia = MEDIA_GATE_RE.test(rawDemandText);
  const needsGuards = GUARD_SURFACE_GATE_RE.test(rawDemandText) || preVibeTriage.vibeReferences.length > 0;
  const needsGitHygiene = Boolean(opts.cleanGit || complexity.isComplexProject || GIT_HYGIENE_GATE_RE.test(rawDemandText));
  const demandEmb = embedText(rawDemandText);
  const flatEmb = ecosystem.embeddings || null;
  const flatDim = ecosystem.embedDim || EMBED_DIM;
  const activeVecs = flatEmb ? null : activeSkills.map((s) => ecosystem.vecByPath.get(s.path) || null);
  const demandCosArr = new Float32Array(activeSkills.length);
  if (flatEmb) {
    for (let si = 0; si < activeSkills.length; si += 1) {
      const idxEmb = activeSkills[si].embedIndex;
      if (idxEmb !== undefined) {
        const off = idxEmb * flatDim;
        let dot = 0;
        for (let k = 0; k < flatDim; k += 1) dot += flatEmb[off + k] * demandEmb[k];
        demandCosArr[si] = dot;
      }
    }
  } else {
    for (let si = 0; si < activeSkills.length; si += 1) {
      if (activeVecs[si]) {
        demandCosArr[si] = cosineSimilarity(activeVecs[si], demandEmb);
      }
    }
  }
  const allFacetsText = facets.join(" ");
  const hayLower = `${allFacetsText} ${(workspaceSignals.detectedTags || []).join(" ")}`.toLowerCase();
  const platformCtx = compilePlatformContext(hayLower);
  const facetCoverage = [];
  const candidateMap = new Map();
  const matchedRules = new Map();
  const matchedAgents = new Map();
  const negativeExcluded = [];
  const negativeSeen = new Set();
  const topNeuralSims = [];
  const userWeightsPath = resolveUserWeightsPath(cacheDir, opts.userId);
  const brain = getBrain(userWeightsPath);

  for (let idx = 0; idx < facets.length; idx += 1) {
    const facet = facets[idx];
    const querySpec = expandConcepts([facet], vocab);
    const compiledQuery = compileQuerySpec(querySpec, workspaceSignals.detectedTags);
    const facetEmb = embedText(facet);

    const top16 = [];
    for (let si = 0; si < activeSkills.length; si += 1) {
      const s = activeSkills[si];
      const baseScore = scoreEntryNumeric(s, compiledQuery);
      let facetCos = 0;
      let hasVec = false;
      if (flatEmb && s.embedIndex !== undefined) {
        hasVec = true;
        const off = s.embedIndex * flatDim;
        for (let k = 0; k < flatDim; k += 1) facetCos += flatEmb[off + k] * facetEmb[k];
      } else if (activeVecs && activeVecs[si]) {
        hasVec = true;
        facetCos = cosineSimilarity(activeVecs[si], facetEmb);
      }
      const neuralCos = hasVec
        ? Math.max(facetCos, 0.7 * facetCos + 0.3 * demandCosArr[si])
        : 0;

      // Skip totally unrelated skills unless semantic full-body embedding signals deep alignment
      if (baseScore === 0 && neuralCos < 0.24) continue;

      const negPenalty = s.negativeTriggers?.length
        ? computeNegativeTriggerPenalty(rawDemandText, s)
        : 0;
      if (negPenalty >= 0.25 && !negativeSeen.has(s.name.toLowerCase())) {
        negativeSeen.add(s.name.toLowerCase());
        negativeExcluded.push({
          name: s.name,
          source: s.source,
          path: s.path,
          penalty: negPenalty,
          reason: `Negative-trigger mismatch ('Do NOT use' clause matched demand, penalty=${negPenalty}).`,
        });
      }

      const platformPen = baseScore > 0 || neuralCos >= 0.24 ? unrequestedPlatformPenalty(s, platformCtx) : 0;
      const semanticLift = baseScore === 0 ? Math.max(0, (neuralCos - 0.2) * 14) : neuralCos * 3.2;
      const adjustedRaw = Math.max(0, baseScore + semanticLift - platformPen - negPenalty * 18);
      const finalScore = Math.round(adjustedRaw * (1 - negPenalty * 0.6) * 10) / 10;
      if (finalScore <= 0) continue;

      if (
        top16.length === 16 &&
        (finalScore < top16[15].finalScore ||
          (finalScore === top16[15].finalScore && s.name.localeCompare(top16[15].skill.name) >= 0))
      ) {
        continue;
      }

      const item = { skill: s, baseScore, neuralCos, negPenalty, platformPen, finalScore };
      let pos = top16.length;
      while (pos > 0) {
        const prev = top16[pos - 1];
        if (
          finalScore > prev.finalScore ||
          (finalScore === prev.finalScore && s.name.localeCompare(prev.skill.name) < 0)
        ) {
          top16[pos] = prev;
          pos -= 1;
        } else {
          break;
        }
      }
      top16[pos] = item;
      if (top16.length > 16) top16.length = 16;
    }

    // Stage 2: Re-rank top 16 candidates with V7 16-dim neural cross-encoder features
    const protSet = preInvariants.protectedTerms || [];
    const scoredSkills = top16.map((c) => {
      const s = c.skill;
      const base = scoreEntry(s, compiledQuery);
      const { slot, phase } = inferSlotAndPhase(s);
      const sLower = s.nameLower ?? s.name.toLowerCase();
      const sToks = new Set(sLower.split(/[-_]+/));
      const isSafetyOrTest = slot === "tdd" || slot === "security" || slot === "verification" || slot === "audit" || slot === "debugging";
      const protHit = !isSafetyOrTest && protSet.some((pt) => (pt.length <= 3 ? sToks.has(pt) : sLower.includes(pt))) ? 0.85 : 0;
      const clashRel =
        (workspaceSignals.detectedTags.includes("nextjs") && /\b(gsap|threejs|composition|react)\b/.test(sLower)) ||
        (workspaceSignals.detectedTags.includes("cloudflare") && /\b(workers|hyperdrive|drizzle|database)\b/.test(sLower))
          ? 1
          : 0;
      const candVec = extractCandidateFeatures({
        neuralCosineSim: Math.max(0, c.neuralCos),
        lexicalScoreNorm: Math.min(1, c.baseScore / 32),
        anchorCoverage: computeCandidateAnchorRatio(facet, s),
        tierReliability: TIER_RELIABILITY_NORM[s.tier] ?? 0.45,
        workspaceTagMatch: workspaceSignals.detectedTags.some(
          (t) =>
            sLower.includes(t) ||
            (s.descLower ?? (s.description || "").toLowerCase()).includes(t)
        )
          ? 1
          : 0,
        crossRefSynergyNorm: Math.min(1, (s.crossRefs?.length || 0) / 4),
        negativeTriggerPenalty: c.negPenalty,
        foreignPlatformPenalty: c.platformPen > 0 ? 1 : 0,
        qualityNorm: 0.85,
        safetyWeight: 1,
        isUncoveredFacet: 1,
        isRemoteOrigin: 0,
        synergyPairMatchNorm: Math.min(1, getCandidateSynergyPotential(s.name) / 8),
        protectedConflictPenalty: protHit,
        specClashRelevance: clashRel,
        phasePriorityNorm: Math.max(0, (4 - phase) / 3),
      });
      const neuralRankScore = brain.scoreCandidate(candVec);
      return {
        ...s,
        origin: "local",
        facetIndex: idx,
        ...base,
        neuralCosineSim: Math.round(c.neuralCos * 1000) / 1000,
        neuralRankScore: Math.round(neuralRankScore * 1000) / 1000,
        negativeTriggerPenalty: c.negPenalty,
        score: c.finalScore,
      };
    });

    scoredSkills.sort((a, b) => b.score - a.score || b.neuralRankScore - a.neuralRankScore || a.name.localeCompare(b.name));

    const bestLocal = scoredSkills[0] || null;
    if (bestLocal) topNeuralSims.push(bestLocal.neuralCosineSim || 0);
    if (scoredSkills[1]) topNeuralSims.push(scoredSkills[1].neuralCosineSim || 0);

    const { ratio: anchorCoverage, missingAnchors } = computeAnchorCoverage(facet, scoredSkills);
    const strength = classifyFacetStrength(bestLocal ? bestLocal.score : 0, anchorCoverage);

    facetCoverage.push({
      facet,
      strength,
      anchorRatio: anchorCoverage,
      missingAnchors,
      bestLocalName: bestLocal ? bestLocal.name : null,
      bestLocalScore: bestLocal ? bestLocal.score : 0,
      needsRemote: strength !== "STRONG",
    });

    for (const s of scoredSkills.slice(0, 4)) {
      const key = s.name.toLowerCase();
      const existing = candidateMap.get(key);
      if (!existing) {
        s.coveredFacets = new Set([idx]);
        candidateMap.set(key, s);
      } else {
        existing.coveredFacets.add(idx);
        if (s.score > existing.score) {
          s.coveredFacets = existing.coveredFacets;
          candidateMap.set(key, s);
        }
      }
    }

    for (const r of ecosystem.rules) {
      if (isForeignToWorkspace(r, workspaceSignals.suggestedExcludes)) continue;
      if (unrequestedPlatformPenalty(r, platformCtx) > 0) continue;
      const scScore = scoreEntryNumeric(r, compiledQuery);
      if (scScore >= 12) {
        const key = r.name.toLowerCase();
        const prev = matchedRules.get(key);
        if (!prev || scScore > prev.score) matchedRules.set(key, { ...r, score: scScore });
      }
    }

    for (const a of ecosystem.agents) {
      if (isForeignToWorkspace(a, workspaceSignals.suggestedExcludes)) continue;
      if (unrequestedPlatformPenalty(a, platformCtx) > 0) continue;
      const scScore = scoreEntryNumeric(a, compiledQuery);
      if (scScore >= 12) {
        const key = a.name.toLowerCase();
        const prev = matchedAgents.get(key);
        if (!prev || scScore > prev.score) matchedAgents.set(key, { ...a, score: scScore });
      }
    }
  }

  const remoteRecommendations = [];
  const remoteExcluded = [];
  let remoteRateLimited = false;

  if (opts.remote) {
    const isCreativeElevation = demandAnalysis?.intentMode === "PROACTIVE_CRAFT_ELEVATION";
    const remoteTargetFacets = facetCoverage.filter(
      (f) =>
        f.needsRemote ||
        (isCreativeElevation && /\b(animejs|gsap|threejs|echarts|phaser|opentelemetry)\b/i.test(f.facet))
    );

    const facetSearchJobs = remoteTargetFacets.map(async (gf) => {
      const facetIdx = facets.indexOf(gf.facet);
      const querySpec = expandConcepts([gf.facet], vocab);
      const compiledQuery = compileQuerySpec(querySpec, workspaceSignals.detectedTags);
      const remoteQuery =
        gf.missingAnchors && gf.missingAnchors.length > 0 ? gf.missingAnchors[0] : gf.facet;

      const searchRes = await searchRemoteSkills(remoteQuery, {
        limit: 4,
        fetchImpl,
        cacheDir: opts.cacheDir || cacheDir,
        noCache: opts.noCache,
        timeoutMs: opts.timeoutMs,
      });
      if (searchRes.rateLimited) {
        remoteRateLimited = true;
      }

      const vetOutcomes = await Promise.allSettled(
        searchRes.results.slice(0, 2).map(async (item) => {
          const vet = await vetRemoteSkill(item.repo, {
            fetchImpl,
            cacheDir: opts.cacheDir || cacheDir,
            noCache: opts.noCache,
            timeoutMs: opts.timeoutMs,
            queryHint: gf.facet,
          });
          return { item, vet };
        })
      );

      return { gf, facetIdx, compiledQuery, vetOutcomes };
    });

    const settledFacets = await Promise.allSettled(facetSearchJobs);

    for (const outcome of settledFacets) {
      if (outcome.status !== "fulfilled") continue;
      const { gf, facetIdx, compiledQuery, vetOutcomes } = outcome.value;

      for (const vo of vetOutcomes) {
        if (vo.status !== "fulfilled") continue;
        const { item, vet } = vo.value;

        if (vet.security.status === "BLOCKED") {
          remoteExcluded.push({
            name: vet.quality.name || item.repo,
            source: item.repo,
            path: item.url,
            reason: `BLOCKED by security vetter (${vet.security.criticalCount} critical findings).`,
          });
          continue;
        }

        // Quality > Speed: disallow weak (<70) or CAUTION remote skills from displacing strong local skills
        const hasStrongLocal = gf.bestLocalScore >= 18;
        if (hasStrongLocal && (vet.quality.score < 70 || vet.security.status === "CAUTION")) {
          remoteExcluded.push({
            name: vet.quality.name || item.repo,
            source: item.repo,
            path: item.url,
            reason: `Quality gate rejected (${vet.security.status}, quality=${vet.quality.score}/100) over strong local skill.`,
          });
          continue;
        }

        const skillFile = vet.files.find((f) => f.file === "SKILL.md");
        const { body } = parseFrontmatterAndBody(skillFile.content);
        const bodyMeta = extractBodyMetadata(body);
        const cachedRemotePath = materializeRemoteCache(vet, {
          cacheDir: opts.cacheDir || cacheDir,
          userId: opts.userId,
        });
        const remoteEntry = {
          kind: "skill",
          origin: vet.synthesized ? "remote-synthesized" : "remote",
          tier: "remote",
          name: vet.quality.name || item.repo.split("/")[1],
          description: vet.quality.description || item.description,
          source: item.repo,
          path: cachedRemotePath || item.url,
          sourceUrl: item.url,
          synthesized: Boolean(vet.synthesized),
          pinnedSha: vet.pinnedSha,
          sha256: vet.sha256,
          security: vet.security,
          quality: vet.quality,
          stars: item.stars || 0,
          headings: bodyMeta.headings,
          crossRefs: bodyMeta.crossRefs,
          userOnly: false,
          facetIndex: facetIdx,
        };

        const remoteHay = `${remoteEntry.name} ${remoteEntry.description} ${remoteEntry.source}`.toLowerCase();
        const coversMissing =
          !gf.missingAnchors ||
          gf.missingAnchors.length === 0 ||
          gf.missingAnchors.some((a) => remoteHay.includes(a));
        const minStars = isCreativeElevation ? 15 : 10;
        if (!coversMissing || (remoteEntry.stars < minStars && (gf.bestLocalScore >= 12 || isCreativeElevation))) {
          continue;
        }

        const rawFit = scoreEntry(remoteEntry, compiledQuery).score;
        const safetyMult = vet.security.status === "SAFE" ? 1.0 : 0.85;
        const qualityBonus = Math.max(0, (vet.quality.score - 60) * 0.12);
        const starBonus = Math.min(Math.log10((item.stars || 0) + 1) * 2.5, 6);
        remoteEntry.score = Math.round((rawFit + qualityBonus + starBonus) * safetyMult * 10) / 10;

        const remoteVec = embedSkillMultiField({ ...remoteEntry, bodyText: body });
        const remoteNeuralCos = cosineSimilarity(remoteVec, embedText(gf.facet));
        remoteEntry.neuralRankScore = brain.scoreCandidate(
          extractCandidateFeatures({
            neuralCosineSim: Math.max(0, remoteNeuralCos),
            lexicalScoreNorm: Math.min(1, rawFit / 32),
            anchorCoverage: 1,
            tierReliability: TIER_RELIABILITY_NORM.remote,
            workspaceTagMatch: 0,
            crossRefSynergyNorm: Math.min(1, (bodyMeta.crossRefs?.length || 0) / 4),
            negativeTriggerPenalty: 0,
            foreignPlatformPenalty: 0,
            qualityNorm: Math.min(1, vet.quality.score / 100),
            safetyWeight: vet.security.status === "SAFE" ? 1 : 0.7,
            isUncoveredFacet: gf.needsRemote ? 1 : 0,
            isRemoteOrigin: 1,
          })
        );

        remoteRecommendations.push({
          facet: gf.facet,
          source: item.repo,
          name: remoteEntry.name,
          pinnedSha: vet.pinnedSha,
          stars: item.stars || 0,
          securityStatus: vet.security.status,
          qualityScore: vet.quality.score,
          unifiedScore: remoteEntry.score,
          beatsLocal: remoteEntry.score > gf.bestLocalScore,
        });

        const key = remoteEntry.name.toLowerCase();
        const existing = candidateMap.get(key);
        if (!existing || remoteEntry.score > existing.score) {
          candidateMap.set(key, remoteEntry);
        }
      }
    }
  }

  const selection = selectOptimalHarness(Array.from(candidateMap.values()), {
    facets,
    maxCore,
    demandText: rawDemandText,
  });

  if (selection.core.length === 0 && activeSkills.length > 0) {
    const fallbackNames = ["verification-before-completion", "code-review", "systematic-debugging", "writing-plans", "brainstorming"];
    let fbSkill = null;
    for (const fn of fallbackNames) {
      fbSkill = activeSkills.find((s) => (s.nameLower || s.name.toLowerCase()) === fn);
      if (fbSkill) break;
    }
    if (fbSkill) {
      const { slot, phase } = inferSlotAndPhase(fbSkill);
      selection.core.push({
        ...fbSkill,
        origin: "local",
        slot,
        phase,
        score: 12,
        marginalUtility: 12,
        fallbackSelected: true,
      });
    }
  }

  topNeuralSims.sort((a, b) => b - a);
  const demandSignals = computeDemandSurfaceSignals({
    rawDemandText,
    demandAnalysis,
    facets,
    workspaceSignals,
    facetCoverage,
    matchedRules,
    matchedAgents,
    negativeExcludedCount: negativeExcluded.length,
    remoteEnabled: Boolean(opts.remote),
    remoteRateLimited,
    modelProfile,
    hostRuntime,
    topNeuralSims,
    preInvariants,
    preVibeTriage,
    complexity,
    needsMedia,
  });
  const demandVec = extractDemandFeatures(demandSignals);
  const intentPrediction = brain.predictIntent(demandVec);
  // Prevent REMOTE_GAP_FIRST when every facet is STRONG locally or remote is not needed
  if (intentPrediction.label === "REMOTE_GAP_FIRST" && demandSignals.gapFacetRatio === 0) {
    intentPrediction.label = "DIRECT_EXECUTE";
  }
  const topologyPrediction = brain.predictTopology(demandVec);
  const effectiveTopology =
    !modelProfile.useSubagents && topologyPrediction.label === "PARALLEL_SUBAGENTS"
      ? "SOLO_SEQUENTIAL"
      : topologyPrediction.label;
  const gearPrediction = brain.predictExecutionGear(demandVec);

  const critic = brain.runQualityCritic({
    core: selection.core,
    intentPrediction,
    demandSignals,
  });

  // Inject missing required safety/verification gates; swap out lowest-utility non-risk slot if full
  for (const gateName of critic.requiredGates) {
    const gateSkill = activeSkills.find((s) => s.nameLower === gateName && !s.userOnly);
    if (!gateSkill || selection.core.some((c) => c.nameLower === gateName)) continue;
    const gateRec = {
      ...gateSkill,
      origin: "local",
      slot: MUTEX_SLOTS[gateName]?.slot || `domain:${gateName}`,
      phase: 3,
      score: 18,
      marginalUtility: 18,
      injectedByCritic: true,
    };
    if (selection.core.length < maxCore) {
      selection.core.push(gateRec);
      if (gateName === "security-review") {
        critic.warnings = critic.warnings.filter((w) => !w.includes("without a security/audit gate"));
      }
    } else if (maxCore >= 2 && gateName === "security-review") {
      // Risk safety gate overrides lowest-utility non-risk/non-debug skill
      let swapIdx = -1;
      let lowestUtil = Infinity;
      for (let i = 0; i < selection.core.length; i += 1) {
        const cur = selection.core[i];
        if (cur.slot === "security" || cur.slot === "debugging" || cur.injectedByCritic) continue;
        if ((cur.marginalUtility ?? cur.score ?? 0) < lowestUtil) {
          lowestUtil = cur.marginalUtility ?? cur.score ?? 0;
          swapIdx = i;
        }
      }
      if (swapIdx !== -1) {
        const displaced = selection.core.splice(swapIdx, 1, gateRec)[0];
        critic.warnings = critic.warnings.filter((w) => !w.includes("without a security/audit gate"));
        if (!selection.conditional.some((c) => c.name === displaced.name)) {
          selection.conditional.unshift({
            name: displaced.name,
            source: displaced.source,
            path: displaced.path,
            origin: displaced.origin || "local",
            score: displaced.score,
            trigger: `Deferred behind mandatory '${gateName}' risk gate.`,
          });
        }
      }
    } else if (!selection.conditional.some((c) => c.name.toLowerCase() === gateName)) {
      selection.conditional.unshift({
        name: gateSkill.name,
        source: gateSkill.source,
        path: gateSkill.path,
        origin: "local",
        score: 18,
        trigger: "Recommended by Neural Quality Critic (risk/deploy gate).",
      });
    }
  }
  selection.core.sort((a, b) => a.phase - b.phase || (b.marginalUtility ?? 0) - (a.marginalUtility ?? 0));

  const selectedRules = Array.from(matchedRules.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, modelProfile.maxRules);
  const selectedAgents = modelProfile.useSubagents
    ? Array.from(matchedAgents.values()).sort((a, b) => b.score - a.score).slice(0, modelProfile.maxAgents)
    : [];

  let workstreamBlueprint = null;
  if (complexity.isComplexProject) {
    workstreamBlueprint = buildWorkstreamBlueprint({
      demandText: rawDemandText,
      facets,
      core: selection.core,
      conditional: selection.conditional,
      rules: selectedRules,
      agents: selectedAgents,
      allSkills: activeSkills,
      allRules: ecosystem.rules,
      allAgents: ecosystem.agents,
      workspaceSignals,
      modelProfile,
      extractDirectives: extractSkillDirectives,
    });
  }

  const actionablePlaybook = extractActionablePlaybook({
    core: selection.core,
    rules: selectedRules,
    workspaceSignals,
    critic,
    demandAnalysis,
    intentPrediction,
    gearPrediction,
    preVibeTriage,
    complexity,
    facets,
    opts,
  });

  let checkpointState = null;
  if (opts.checkpoint && workstreamBlueprint) {
    const cpPath = resolveCheckpointPath(cacheDir, cwd, opts.checkpointFile, opts.userId);
    checkpointState = saveCheckpoint(cpPath, workstreamBlueprint, rawDemandText, cwd);
  }

  const recommendedCraftStack = matchCraftCatalog(rawDemandText, facets, activeSkills);

  // Lazy V6/V7 engines: execute heavy checks only when triggered so hot-path warm latency stays low
  const mediaPipeline = needsMedia
    ? buildMediaPipeline({ demandText: rawDemandText, availableSkills: activeSkills })
    : { vpu: { active: false, skills: [], specs: [] }, apu: { active: false, skills: [], specs: [] }, avSyncGate: { active: false, waveOrder: [] }, requiredBinaries: [] };

  const thinkingReport = runThinkingEngine({
    demandText: rawDemandText,
    cwd,
    workspaceSignals,
    demandAnalysis: demandAnalysis || {},
    selectedSkills: selection.core,
    complexity,
    deepForensics: Boolean(opts.deepForensics || preVibeTriage.hasStackTrace),
    requiredBins: mediaPipeline.requiredBinaries || [],
  });

  const masteryContract = needsGuards
    ? buildAntiSlopAndMasteryContract({
        demandText: rawDemandText,
        availableSkills: activeSkills,
        noTaste: Boolean(opts.noTaste),
      })
    : null;

  const subagentDispatchPlan =
    workstreamBlueprint && modelProfile.useSubagents && !opts.noSubagents
      ? compileSubagentDispatchPlan({
          workstreamBlueprint,
          modelProfile,
          hostRuntime,
          antiSlopContract: masteryContract,
          vpuApu: mediaPipeline,
          protectedInvariants: thinkingReport.invariants.protectedTerms,
        })
      : null;

  const gitHygiene = needsGitHygiene
    ? cleanGitAudit(cwd, { applyExclude: Boolean(opts.cleanGit) })
    : null;

  const modelPromptBrief = compileModelPromptAdapter(modelProfile, {
    goal: rawDemandText,
    contextItems: [
      ...(workspaceSignals.detectedTags || []).map((t) => `Stack: ${t}`),
      ...selection.core.map((c) => `Skill: ${c.name} (${c.path})`),
      ...thinkingReport.specClashes.map((sc) => `Spec Clash Fix: ${sc.resolution}`),
    ],
    positiveRecipe: [
      ...(masteryContract?.frontendRecipe || []),
      ...(masteryContract?.backendRecipe || []),
      ...(mediaPipeline.avSyncGate?.waveOrder || []),
    ].slice(0, 6),
    hardGates: [
      ...(masteryContract?.securityDisciplineGates || []),
      ...thinkingReport.invariants.regressionGuards,
    ].slice(0, 5),
    thinkingEffort: thinkingReport.cognitive.thinkingEffort,
  });

  return {
    workspaceSignals,
    modelProfile,
    demandAnalysis,
    facetCoverage,
    core: selection.core,
    conditional: selection.conditional,
    rules: selectedRules,
    agents: selectedAgents,
    userOnlyPrompts: selection.userOnlyPrompts,
    remoteRecommendations,
    remoteRateLimited,
    excluded: [...selection.excluded, ...negativeExcluded, ...remoteExcluded, ...foreignExcluded.slice(0, 8)],
    executionMode: actionablePlaybook.executionMode,
    actionablePlaybook,
    workstreamBlueprint,
    recommendedCraftStack,
    checkpointState,
    thinkingReport,
    masteryContract,
    mediaPipeline,
    subagentDispatchPlan,
    gitHygiene,
    modelPromptBrief,
    neuralDecision: {
      architectureVersion: brain.weights?.isV7 ? "v7-residual-ensemble" : "v3-mlp-fallback",
      intentLabel: intentPrediction.label,
      intentProbs: intentPrediction.probs,
      confidence: intentPrediction.confidence,
      margin: intentPrediction.margin,
      lowConfidenceWarning: intentPrediction.lowConfidence,
      topology: effectiveTopology,
      topologyProbs: topologyPrediction.probs,
      gearLabel: gearPrediction.label,
      gearConfidence: gearPrediction.confidence,
      gearProbs: gearPrediction.probs,
      hostRuntime,
      cacheHit: ecosystem.cacheHit,
      negativeExcluded,
      criticWarnings: critic.warnings,
      requiredGates: critic.requiredGates,
      demandVec: Array.from(demandVec),
      latencyMs: Math.round((performance.now() - tStart) * 100) / 100,
    },
  };
}

const directivesCache = new Map();

function extractSkillDirectives(filePath, mtimeMs = 0) {
  const cacheKey = filePath ? `${filePath}:${mtimeMs}` : "";
  if (cacheKey && directivesCache.has(cacheKey)) {
    return directivesCache.get(cacheKey);
  }
  const checklistSteps = [];
  const antiPatterns = [];
  if (!filePath || /^https?:\/\//i.test(filePath)) {
    return { checklistSteps, antiPatterns };
  }
  let raw = "";
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return { checklistSteps, antiPatterns };
  }
  const { body } = parseFrontmatterAndBody(raw);
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let inCodeFence = false;
  let currentHeading = "";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith("```")) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || !line) continue;
    if (line.startsWith("#")) {
      currentHeading = line.replace(/^#+\s*/, "").toLowerCase();
      continue;
    }
    if (/\b(when to use|when to activate|table of contents|related skills)\b/.test(currentHeading)) {
      continue;
    }

    const clean = line
      .replace(/^(\d+[.)]|[-*+])\s+/, "")
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .trim();
    if (clean.length < 12 || clean.length > 180) continue;

    if (/\b(never|do not|don't|avoid|forbid|must not|red flag)\b/i.test(clean)) {
      if (antiPatterns.length < 3 && !antiPatterns.includes(clean)) antiPatterns.push(clean);
    } else if (/^(\d+[.)]|[-*+])\s+/.test(line) || /\b(always|must|verify|run|reproduce|check|ensure|use |prefer )\b/i.test(clean)) {
      if (checklistSteps.length < 4 && !checklistSteps.includes(clean)) checklistSteps.push(clean);
    }
    if (checklistSteps.length >= 4 && antiPatterns.length >= 3) break;
  }
  const res = { checklistSteps, antiPatterns };
  if (cacheKey) {
    if (directivesCache.size >= 512) directivesCache.clear();
    directivesCache.set(cacheKey, res);
  }
  return res;
}

function extractActionablePlaybook({
  core,
  rules,
  workspaceSignals,
  critic,
  demandAnalysis,
  intentPrediction,
  gearPrediction,
  preVibeTriage,
  complexity,
  facets,
  opts,
}) {
  let executionMode = "FAST_TRACK";
  if (opts.planOnly || opts.plan) {
    executionMode = "PLAN_ONLY";
  } else if (complexity?.isComplexProject) {
    executionMode = "DEEP_ORCHESTRATED";
  } else if (
    intentPrediction.label !== "DIRECT_EXECUTE" ||
    preVibeTriage?.scopeLock ||
    critic.warnings.length > 0 ||
    (demandAnalysis?.clarifyingPrompts?.length || 0) > 0 ||
    (gearPrediction?.label === "CRAFT_OR_RISK" && gearPrediction?.confidence >= 0.72)
  ) {
    executionMode = "CRAFT_OR_RISK";
  }

  const sliceQuery = (opts.demand || (facets || []).join(" ") || "").trim();
  const skills = core.map((c) => {
    const { checklistSteps, antiPatterns } = extractSkillDirectives(c.path, c.mtimeMs || 0);
    const sliced = c.path && c.name !== "skill-harnesser" ? sliceSkillContext(c.path, sliceQuery, 2) : { topFiles: [] };
    return {
      name: c.name,
      phase: c.phase,
      slot: c.slot,
      path: c.path,
      checklistSteps,
      antiPatterns,
      slicedRefs: (sliced.topFiles || []).map((f) => f.relPath),
    };
  });

  const activeRules = rules.map((r) => {
    const { checklistSteps, antiPatterns } = extractSkillDirectives(r.path, r.mtimeMs || 0);
    return {
      name: r.name,
      path: r.path,
      highlights: [...antiPatterns, ...checklistSteps].slice(0, 2),
    };
  });

  return {
    executionMode,
    verifyCommands: workspaceSignals.verifyCommands || [],
    skills,
    activeRules,
    verificationGate:
      demandAnalysis?.requiresVerificationGate !== false
        ? "Run real project verification commands and inspect exit code 0 before claiming done."
        : null,
  };
}

function logOutcomeFeedback(cacheDir, decision, feedback, demand, userId = "") {
  const outcomesPath = resolveUserOutcomesPath(cacheDir, userId);
  fs.mkdirSync(path.dirname(outcomesPath), { recursive: true });
  let resolvedFeedback = feedback;
  if (feedback === "auto") {
    const hasWarnings = (decision.neuralDecision?.criticWarnings?.length || 0) > 0;
    const lowMargin = Boolean(decision.neuralDecision?.lowConfidenceWarning);
    const gitDirty = decision.gitHygiene ? !decision.gitHygiene.clean : false;
    const emptyCore = (decision.core?.length || 0) === 0;
    resolvedFeedback = !hasWarnings && !lowMargin && !gitDirty && !emptyCore ? "good" : "bad";
  }
  const entry = {
    timestamp: new Date().toISOString(),
    userId: userId || "default",
    feedback: resolvedFeedback,
    feedbackSource: feedback === "auto" ? "auto" : "explicit",
    demand,
    intentLabel: decision.neuralDecision.intentLabel,
    topologyLabel: decision.neuralDecision.topology,
    gearLabel: decision.executionMode,
    demandVec: decision.neuralDecision.demandVec,
    coreNames: decision.core.map((c) => c.name),
  };
  fs.appendFileSync(outcomesPath, `${JSON.stringify(entry)}\n`, "utf8");
  return outcomesPath;
}

export function runDoctorCheck() {
  const pkgPath = path.join(SKILL_DIR, "package.json");
  let version = "7.0.0";
  const checks = [];
  const warnings = [];

  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    version = pkg.version || version;
    const exportTargets = Object.values(pkg.exports || {});
    const missingExports = exportTargets.filter((rel) => !fs.existsSync(path.resolve(SKILL_DIR, rel)));
    checks.push({
      check: "package.json",
      ok: missingExports.length === 0,
      version,
      exportsCount: exportTargets.length,
      missingExports,
    });
  } catch (e) {
    checks.push({ check: "package.json", ok: false, error: e.message });
  }

  const skillMdPath = path.join(SKILL_DIR, "SKILL.md");
  try {
    const rawSkill = fs.readFileSync(skillMdPath, "utf8");
    const q = auditSkillQuality(rawSkill);
    const linkRe = /\]\(([^)]+)\)/g;
    const brokenLinks = [];
    let m;
    while ((m = linkRe.exec(rawSkill)) !== null) {
      const target = m[1].split("#")[0].trim();
      if (!target || /^https?:\/\//i.test(target) || target.startsWith("file://")) continue;
      if (!fs.existsSync(path.resolve(SKILL_DIR, target))) brokenLinks.push(target);
    }
    const ok = q.score === 100 && q.wordCount < 450 && brokenLinks.length === 0;
    checks.push({ check: "SKILL.md", ok, score: q.score, wordCount: q.wordCount, brokenLinks, issues: q.issues });
  } catch (e) {
    checks.push({ check: "SKILL.md", ok: false, error: e.message });
  }

  const requiredFiles = [
    ".gitignore",
    ".gitattributes",
    "LICENSE",
    "README.md",
    "SECURITY.md",
    ".github/dependabot.yml",
    ".github/workflows/ci.yml",
    ".github/workflows/codeql.yml",
    "data/brain-weights.json",
    "data/craft-catalog.json",
    "data/training-scenarios.json",
    "references/demand-taxonomy.md",
    "references/harness-patterns.md",
    "references/model-adaptation.md",
    "references/model-prompt-guides.md",
    "references/craft-catalog.md",
    "scripts/discover-skills.mjs",
    "scripts/index-cache.mjs",
    "scripts/neural-brain.mjs",
    "scripts/thinking-engine.mjs",
    "scripts/context-slicer.mjs",
    "scripts/anti-slop-guard.mjs",
    "scripts/media-units.mjs",
    "scripts/git-hygiene-guard.mjs",
    "scripts/subagent-orchestrator.mjs",
    "scripts/workstream-planner.mjs",
    "scripts/model-profiles.mjs",
    "scripts/runtime-adapter.mjs",
    "scripts/fetch-remote-skill.mjs",
    "scripts/run-tests.mjs",
    "scripts/train-brain.mjs",
    "scripts/decide-harness.mjs",
  ];
  const missingFiles = requiredFiles.filter((rel) => !fs.existsSync(path.join(SKILL_DIR, rel)));
  checks.push({ check: "linked-assets", ok: missingFiles.length === 0, total: requiredFiles.length, missingFiles });

  try {
    const giText = fs.readFileSync(path.join(SKILL_DIR, ".gitignore"), "utf8");
    const hasIgnoreCache = /\.cache\//.test(giText) && /\.env/.test(giText);
    const gitState = cleanGitAudit(SKILL_DIR);
    checks.push({ check: "git-deployment-hygiene", ok: hasIgnoreCache && gitState.clean, leaks: gitState.leaks });
  } catch (e) {
    checks.push({ check: "git-deployment-hygiene", ok: false, error: e.message });
  }

  let brainOk = true;
  try {
    const brain = getBrain();
    const catalog = getCraftCatalog();
    const scenarios = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, "data", "training-scenarios.json"), "utf8"));
    brainOk = Boolean(brain.weights) && Array.isArray(catalog.items) && catalog.items.length > 0 && Boolean(scenarios);
    checks.push({ check: "neural-brain-and-data", ok: brainOk, craftItems: catalog.items.length });
  } catch (e) {
    checks.push({ check: "neural-brain-and-data", ok: false, error: e.message });
  }

  const probeModels = ["claude-opus-4-6", "o4-mini", "gpt-5", "gemini-3-pro", "deepseek-r1", "qwen2.5-7b"];
  const adapterFamilies = probeModels.map((m) => {
    const p = inferModelProfile(m);
    const a = compileModelPromptAdapter(p, { goal: "Doctor probe", contextItems: ["node"], positiveRecipe: ["verify"], hardGates: ["secrets"] });
    return { model: m, profile: p.profile, family: a.family, ok: Boolean(a.compiledPrompt) };
  });
  checks.push({ check: "model-adapters", ok: adapterFamilies.every((x) => x.ok), count: adapterFamilies.length });

  const bins = probeLocalBinaries(["node", "git", "ffmpeg", "ffprobe"]);
  if (!bins.ffmpeg?.available || !bins.ffprobe?.available) {
    warnings.push("ffmpeg/ffprobe missing on PATH (VPU/APU binary verification degraded until installed).");
  }
  checks.push({ check: "binaries", ok: Boolean(bins.node?.available), bins });

  const allOk = checks.every((c) => c.ok);
  return {
    status: allOk ? "READY" : "FAILED",
    version,
    skillDir: SKILL_DIR,
    checks,
    warnings,
  };
}

function parseCli(argv) {
  const opts = {
    cwd: process.cwd(),
    cacheDir: "",
    remote: false,
    noCache: false,
    noSubagents: false,
    noShell: false,
    host: "",
    noTaste: false,
    cleanGit: false,
    deepForensics: false,
    userId: "",
    status: "done",
    explain: "",
    model: "",
    profile: "",
    contextK: undefined,
    demand: "",
    maxCore: undefined,
    feedback: "",
    retrain: false,
    checkpoint: false,
    reharness: false,
    checkpointFile: "",
    completeWave: "",
    verbose: false,
    planOnly: false,
    doctor: false,
    version: false,
    json: false,
    facets: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--cwd" && i + 1 < argv.length) {
      opts.cwd = path.resolve(argv[++i]);
    } else if (arg === "--cache-dir" && i + 1 < argv.length) {
      opts.cacheDir = path.resolve(argv[++i]);
    } else if (arg === "--model" && i + 1 < argv.length) {
      opts.model = argv[++i];
    } else if (arg === "--profile" && i + 1 < argv.length) {
      opts.profile = argv[++i];
    } else if (arg === "--context-k" && i + 1 < argv.length) {
      opts.contextK = Number.parseInt(argv[++i], 10);
    } else if (arg === "--user-id" && i + 1 < argv.length) {
      opts.userId = argv[++i];
    } else if (arg === "--status" && i + 1 < argv.length) {
      opts.status = argv[++i];
    } else if (arg === "--explain" && i + 1 < argv.length) {
      opts.explain = argv[++i];
    } else if (arg === "--no-taste") {
      opts.noTaste = true;
    } else if (arg === "--clean-git") {
      opts.cleanGit = true;
    } else if (arg === "--deep-forensics") {
      opts.deepForensics = true;
    } else if (arg === "--demand" && i + 1 < argv.length) {
      opts.demand = argv[++i];
    } else if (arg === "--max-core" && i + 1 < argv.length) {
      opts.maxCore = Number.parseInt(argv[++i], 10) || undefined;
    } else if (arg === "--feedback" && i + 1 < argv.length) {
      opts.feedback = argv[++i];
    } else if (arg === "--retrain") {
      opts.retrain = true;
    } else if (arg === "--remote") {
      opts.remote = true;
    } else if (arg === "--no-cache") {
      opts.noCache = true;
    } else if (arg === "--no-subagents") {
      opts.noSubagents = true;
    } else if (arg === "--no-shell") {
      opts.noShell = true;
    } else if (arg === "--host" && i + 1 < argv.length) {
      opts.host = argv[++i];
    } else if (arg === "--verbose") {
      opts.verbose = true;
    } else if (arg === "--checkpoint") {
      opts.checkpoint = true;
    } else if (arg === "--reharness") {
      opts.reharness = true;
    } else if (arg === "--checkpoint-file" && i + 1 < argv.length) {
      opts.checkpoint = true;
      opts.checkpointFile = argv[++i];
    } else if (arg === "--complete-wave" && i + 1 < argv.length) {
      opts.completeWave = argv[++i];
    } else if (arg === "--plan") {
      opts.planOnly = true;
    } else if (arg === "--doctor") {
      opts.doctor = true;
    } else if (arg === "--version" || arg === "-v") {
      opts.version = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node decide-harness.mjs [--cwd <dir>] [--cache-dir <dir>] [--host <name>] [--model <name>] [--profile auto|compact|balanced|reasoning] [--context-k <n>] [--user-id <id>] [--explain simple] [--no-taste] [--clean-git] [--no-subagents] [--remote] [--no-cache] [--max-core <n>] [--demand \"<raw text>\"] [--feedback good|bad|auto] [--retrain] [--checkpoint] [--reharness] [--complete-wave <id>] [--status done|failed] [--plan] [--doctor] [--version] [--verbose] [--json] [facet1 ...]"
      );
      process.exit(0);
    } else if (!arg.startsWith("-")) {
      opts.facets.push(arg);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  const cacheDir = resolveCacheDir(opts);

  if (opts.version) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, "package.json"), "utf8"));
      console.log(`skill-harnesser v${pkg.version || "7.0.0"}`);
    } catch {
      console.log("skill-harnesser v7.0.0");
    }
    return;
  }

  if (opts.doctor) {
    const report = runDoctorCheck();
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`skill-harnesser v${report.version} Doctor: ${report.status}`);
      for (const c of report.checks) {
        console.log(`- [${c.ok ? "OK" : "FAIL"}] ${c.check}`);
      }
      for (const w of report.warnings) console.log(`- [WARN] ${w}`);
    }
    process.exitCode = report.status === "READY" ? 0 : 1;
    return;
  }

  if (opts.completeWave && opts.facets.length === 0 && !opts.demand) {
    const cpPath = resolveCheckpointPath(cacheDir, opts.cwd, opts.checkpointFile, opts.userId);
    const updated = completeCheckpointWave(cpPath, opts.completeWave, opts.status);
    if (!updated) {
      console.error(`No checkpoint found at ${cpPath}. Run with --checkpoint first.`);
      process.exit(1);
    }
    console.log(JSON.stringify(updated, null, 2));
    return;
  }

  if (opts.retrain && opts.facets.length === 0 && !opts.demand) {
    const outWeightsPath = resolveUserWeightsPath(cacheDir, opts.userId) || undefined;
    const res = trainBrainFromCorpus(undefined, {
      includeOutcomes: true,
      outcomesPath: resolveUserOutcomesPath(cacheDir, opts.userId),
      outputPath: outWeightsPath,
    });
    const cacheKey = outWeightsPath ? path.resolve(outWeightsPath) : "__default__";
    brainCacheByPath.set(cacheKey, new NeuralBrain(res.weights));
    console.log(
      JSON.stringify(
        {
          retrained: true,
          userIsolated: Boolean(outWeightsPath),
          valIntentAccuracy: res.valIntentAccuracy,
          valTopoAccuracy: res.valTopoAccuracy,
          valGearAccuracy: res.valGearAccuracy,
          valPairAccuracy: res.valPairAccuracy,
          metadata: res.weights.metadata,
        },
        null,
        2
      )
    );
    return;
  }

  let reharnessContext = null;
  if (opts.reharness) {
    const cpPath = resolveCheckpointPath(cacheDir, opts.cwd, opts.checkpointFile, opts.userId);
    const cp = loadCheckpoint(cpPath);
    if (cp) {
      const focusWaves = [];
      for (const w of cp.waves || []) {
        if (w.status === "failed" || w.status === "in_progress") focusWaves.push(w.id);
        for (const ws of w.workstreams || []) {
          if (ws.status === "failed" || ws.status === "in_progress") focusWaves.push(ws.id);
        }
      }
      reharnessContext = {
        checkpointPath: cpPath,
        focusWaves,
        recoveryRequired: Boolean(cp.recoveryRequired),
      };
      if (!opts.demand && opts.facets.length === 0 && cp.demand) {
        opts.demand = `${cp.demand}${focusWaves.length ? ` (reharness wave recovery: ${focusWaves.join(", ")})` : ""}`;
      }
    }
  }

  if (opts.facets.length === 0 && !opts.demand) {
    console.error("Provide --demand \"<text>\" or at least one facet string.");
    process.exit(1);
  }

  const decision = await decideHarness(opts.facets, opts);
  if (reharnessContext) decision.reharnessContext = reharnessContext;
  if (opts.feedback === "good" || opts.feedback === "bad" || opts.feedback === "auto") {
    const logPath = logOutcomeFeedback(cacheDir, decision, opts.feedback, opts.demand || opts.facets.join(" "), opts.userId);
    decision.neuralDecision.feedbackLogged = logPath;
  }
  if (opts.retrain) {
    const outWeightsPath = resolveUserWeightsPath(cacheDir, opts.userId) || undefined;
    const res = trainBrainFromCorpus(undefined, {
      includeOutcomes: true,
      outcomesPath: resolveUserOutcomesPath(cacheDir, opts.userId),
      outputPath: outWeightsPath,
    });
    const cacheKey = outWeightsPath ? path.resolve(outWeightsPath) : "__default__";
    brainCacheByPath.set(cacheKey, new NeuralBrain(res.weights));
    decision.neuralDecision.retrained = {
      userIsolated: Boolean(outWeightsPath),
      valIntentAccuracy: res.valIntentAccuracy,
      valTopoAccuracy: res.valTopoAccuracy,
      valGearAccuracy: res.valGearAccuracy,
      valPairAccuracy: res.valPairAccuracy,
    };
  }

  if (opts.json) {
    console.log(JSON.stringify(decision, null, 2));
    return;
  }

  const nd = decision.neuralDecision;
  const pb = decision.actionablePlaybook;
  const mp = decision.modelProfile;
  const tr = decision.thinkingReport;

  if (opts.explain === "simple") {
    console.log(`What I'm Building: ${opts.demand || opts.facets.join(", ")}`);
    console.log(`Approach: ${pb.executionMode} | Safety Effort: ${tr?.cognitive?.thinkingEffort || "medium"} (${tr?.cognitive?.reversibility || "two-way-door"})`);
    if (tr?.invariants?.protectedTerms?.length) {
      console.log(`What I'm Protecting: ${tr.invariants.protectedTerms.join(", ")} (kept untouched except regression verification)`);
    }
    if (decision.masteryContract?.artDirection) {
      console.log(`Visual Style: ${decision.masteryContract.artDirection}`);
    }
    if (decision.masteryContract?.securityDisciplineGates?.length) {
      console.log(`Security Lock: ${decision.masteryContract.securityDisciplineGates[0]}`);
    }
    if (pb.verifyCommands.length > 0) {
      console.log(`Live Verify Check: ${pb.verifyCommands.join(" | ")}`);
    }
    return;
  }

  console.log(
    `Mode: ${pb.executionMode} | Brain: ${nd.architectureVersion} (gear=${nd.gearLabel} ${nd.gearConfidence}) | Intent: ${nd.intentLabel} (${nd.confidence}) | Pattern: ${tr?.cognitive?.pattern || "FIRST_PRINCIPLES"} (effort=${tr?.cognitive?.thinkingEffort || "medium"}, ${tr?.cognitive?.reversibility || "two-way-door"}) | Model: ${mp.profile}/${mp.modelFamily || "default"} (maxCore=${mp.maxCore})`
  );
  if (decision.reharnessContext) {
    console.log(
      `Reharness: checkpoint=${decision.reharnessContext.checkpointPath} | recoveryRequired=${decision.reharnessContext.recoveryRequired} | focus=${decision.reharnessContext.focusWaves.join(", ") || "all"}`
    );
  }
  if (tr?.invariants?.protectedTerms?.length) {
    console.log(
      `Protected Invariants: ${tr.invariants.protectedTerms.join(", ")}${tr.invariants.regressionGuards[0] ? ` | ${tr.invariants.regressionGuards[0]}` : ""}`
    );
  }
  if (decision.masteryContract) {
    const mc = decision.masteryContract;
    console.log("\n### V7 Anti-Slop & Security Mastery Contract");
    if (mc.artDirection) console.log(`- [Art Direction] ${mc.artDirection}${mc.blendedSkills?.length ? ` (skills: ${mc.blendedSkills.join(", ")})` : ""}`);
    for (const r of [...mc.frontendRecipe, ...mc.backendRecipe].slice(0, 3)) console.log(`- [Recipe] ${r}`);
    for (const g of mc.securityDisciplineGates) console.log(`- [HARD GATE] ${g}`);
  }
  if (tr?.specClashes?.length > 0) {
    console.log("\n### Counterfactual Spec-Clash Guards");
    for (const sc of tr.specClashes) console.log(`- [${sc.severity}] ${sc.resolution}`);
  }
  if (decision.mediaPipeline?.vpu?.active || decision.mediaPipeline?.apu?.active) {
    const mp2 = decision.mediaPipeline;
    console.log(`\n### Media Units (VPU=${mp2.vpu.active}, APU=${mp2.apu.active})`);
    for (const s of [...mp2.apu.specs, ...mp2.vpu.specs, ...mp2.avSyncGate.waveOrder]) {
      console.log(`- ${s}`);
    }
  }
  if (decision.gitHygiene && !decision.gitHygiene.clean) {
    console.log("\n### Clean-Git / Zero-AI-Footprint Alerts");
    for (const lk of decision.gitHygiene.leaks) console.log(`- [${lk.kind}] ${lk.path}: ${lk.action}`);
  }
  if (decision.demandAnalysis?.typoCorrections?.length > 0) {
    console.log(
      `Typo fixes: ${decision.demandAnalysis.typoCorrections.map((c) => `${c.raw}->${c.corrected}`).join(", ")}`
    );
  }
  if (pb.verifyCommands.length > 0) {
    console.log(`Repo verify commands: ${pb.verifyCommands.join(" | ")}`);
  }
  if (decision.workspaceSignals.repoScale === "monorepo") {
    console.log(
      `Repo scale: monorepo (${decision.workspaceSignals.packageCount} packages) | Infra: ${decision.workspaceSignals.infraSignals.join(", ") || "none"} | Migrations: ${decision.workspaceSignals.migrationDirs.join(", ") || "none"}`
    );
  }
  if (nd.criticWarnings.length > 0) {
    console.log("\n### Quality Critic Warnings");
    for (const w of nd.criticWarnings) console.log(`- [WARN] ${w}`);
  }
  if (decision.demandAnalysis?.clarifyingPrompts?.length > 0 && pb.executionMode !== "FAST_TRACK") {
    console.log("\n### Clarify Before Destructive/Unclear Edits");
    for (const q of decision.demandAnalysis.clarifyingPrompts) console.log(`- ${q}`);
  }

  if (decision.workstreamBlueprint) {
    const wb = decision.workstreamBlueprint;
    console.log(
      `\n### Complex Project Wave Blueprint (Complexity ${wb.complexity.complexityScore}/10, Clusters: ${wb.complexity.activeClusters.join(", ")})`
    );
    if (wb.orchestrationSpine) {
      console.log(`Orchestration Spine: **${wb.orchestrationSpine.name}** (${wb.orchestrationSpine.path})`);
    }
    const w0 = wb.waves[0];
    console.log(`\n- **${w0.id.toUpperCase()} (${w0.title})** [Sequential Gate]`);
    if (w0.leadSkill) console.log(`  * Lead: ${w0.leadSkill.name} (${w0.leadSkill.path})`);
    if (w0.specialistAgent) console.log(`  * Agent: ${w0.specialistAgent.name}`);
    console.log(`  * Baseline: ${w0.baselineVerify}`);

    const w1 = wb.waves[1];
    console.log(`\n- **${w1.id.toUpperCase()} (${w1.title})** [${w1.parallelizable ? "Parallelizable Subagents" : "Sequential Slices"}]`);
    for (const ws of w1.workstreams) {
      console.log(`  * [${ws.id}] **${ws.title}** (${ws.mode}, dependsOn=${ws.dependsOn.join(",")})`);
      if (ws.leadSkill) console.log(`    - Skill: ${ws.leadSkill.name} (${ws.leadSkill.path})`);
      if (ws.rule) console.log(`    - Rule: ${ws.rule.name} (${ws.rule.path})`);
      if (ws.specialistAgent) console.log(`    - Agent: ${ws.specialistAgent.name}`);
      console.log(`    - Scope: ${ws.scopeContract}`);
      for (const st of (ws.directives?.checklistSteps || []).slice(0, 2)) console.log(`    - Do: ${st}`);
    }

    const w2 = wb.waves[2];
    console.log(`\n- **${w2.id.toUpperCase()} (${w2.title})** [dependsOn=${w2.dependsOn.join(",")}]`);
    console.log(`  * Skills: ${w2.skills.map((s) => s.name).join(", ") || "none"}`);
    if (w2.specialistAgents.length > 0) console.log(`  * Agents: ${w2.specialistAgents.map((a) => a.name).join(", ")}`);
    console.log(`  * Verify: ${w2.verifyCommands.join(" | ")}`);
  }

  console.log("\n### Actionable Playbook");
  for (const s of pb.skills) {
    console.log(`- Phase ${s.phase} **${s.name}** (${s.path})${s.slicedRefs?.length ? ` [Slices: ${s.slicedRefs.join(", ")}]` : ""}`);
    for (const step of s.checklistSteps.slice(0, 3)) console.log(`  * Do: ${step}`);
    for (const anti of s.antiPatterns.slice(0, 2)) console.log(`  * Avoid: ${anti}`);
  }
  if (decision.subagentDispatchPlan?.enabled) {
    const sdp = decision.subagentDispatchPlan;
    console.log(`\n### Subagent Dispatch Plan (${sdp.executionOrder}, maxConcurrent=${sdp.maxConcurrent}, waves=${sdp.dispatchWaves.map((w) => `[${w.join(",")}]`).join(" -> ")})`);
    for (const pkt of sdp.packets) {
      console.log(`- [${pkt.workstreamId}] type=${pkt.subagentType} model=${pkt.recommendedModel} workspace=${pkt.workspaceMode} writeGlobs=${pkt.writeGlobs.join(", ")}`);
    }
    console.log(REQUIRED_SUBAGENT_RETURN_CONTRACT);
  }
  if (decision.modelPromptBrief?.guideRules?.length) {
    console.log(`\n### Model Prompt Adapter (${decision.modelPromptBrief.family})`);
    console.log(`- ${decision.modelPromptBrief.guideRules[0]}`);
  }
  if (pb.activeRules.length > 0) {
    console.log("\n### Active Rules");
    for (const r of pb.activeRules) {
      console.log(`- **${r.name}** (${r.path})${r.highlights.length ? ` -> ${r.highlights[0]}` : ""}`);
    }
  }
  if (decision.agents.length > 0) {
    console.log("\n### Companion Specialist Agents");
    for (const a of decision.agents) console.log(`- ${a.name} (${a.source}): ${a.path}`);
  }
  if (decision.recommendedCraftStack?.length > 0) {
    console.log("\n### Curated 6-Pillar Craft Stack (Taste / UI / Motion / Texture / Worlds / Projects)");
    for (const cs of decision.recommendedCraftStack) {
      const tag = cs.installedSkills.length ? `[Installed skill: ${cs.installedSkills.join(", ")}]` : `[Library: ${cs.url}]`;
      console.log(`- [${cs.pillar}] **${cs.name}** ${tag} -> ${cs.usageHint}`);
    }
  }
  if (decision.remoteRecommendations.length > 0) {
    console.log("\n### Remote GitHub Candidates (Vetted)");
    for (const rr of decision.remoteRecommendations) {
      console.log(
        `- ${rr.source} (*${rr.stars}) -> ${rr.name} | ${rr.securityStatus} | Quality ${rr.qualityScore}/100 | Beats local: ${rr.beatsLocal}`
      );
    }
  }
  if (decision.remoteRateLimited) {
    console.log("\n[Notice] GitHub unauthenticated Search API rate-limit hit; set GITHUB_TOKEN or retry shortly.");
  }
  if (decision.userOnlyPrompts.length > 0) {
    console.log("\n### User-Invoked Only (Inform User)");
    for (const u of decision.userOnlyPrompts) {
      console.log(`- ${u.command} (${u.source}): ${u.path}`);
    }
  }

  if (opts.verbose) {
    console.log(
      `\n### Diagnostics (Cache=${nd.cacheHit ? "WARM HIT" : "REBUILT"}, Latency=${nd.latencyMs}ms, Margin=${nd.margin})`
    );
    console.log(
      `Workspace tags: ${decision.workspaceSignals.detectedTags.join(", ") || "none"} | Auto-excludes: ${decision.workspaceSignals.suggestedExcludes.join(",") || "none"}`
    );
    for (const fc of decision.facetCoverage) {
      console.log(
        `- [${fc.strength}] "${fc.facet}" -> ${fc.bestLocalName || "none"} (${fc.bestLocalScore})${fc.needsRemote ? " -> REMOTE" : ""}`
      );
    }
    if (nd.negativeExcluded.length > 0) {
      for (const ne of nd.negativeExcluded.slice(0, 5)) {
        console.log(`- Excluded ${ne.name} (penalty=${ne.penalty}): ${ne.reason}`);
      }
    }
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
