#!/usr/bin/env node
/**
 * Routing Test Kit & High-Threshold Deterministic Lookup:
 * - Multi-host skill discovery including ~/.claude/plugins/ and ~/.gemini/config/plugins/
 * - Tags repo-local skills as untrusted (requires explicit human approval before activation)
 * - Deterministic lexical scorer with strict minScore threshold (trivial prompts return [])
 * - Quantitative suite evaluator (>=90% TP recall, 100% empty on unrelated prompts)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { NeuralBrain, computeTeamSynergyBoost, extractDemandFeatures } from "./neural-brain.mjs";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from", "how",
  "i", "in", "into", "is", "it", "just", "look", "make", "me", "my", "no", "of", "on", "or",
  "our", "out", "please", "should", "so", "tbh", "that", "the", "this", "to", "use", "using",
  "we", "what", "when", "where", "which", "who", "with", "you", "your",
]);

const TRIVIAL_NO_SKILL_RE =
  /^\s*(?:fix\s+(?:the\s+)?typo\b|rename\s+\w+\s+to\b|what\s+does\s+this\b|write\s+a\s+haiku\b|bump\s+\w+\s+to\b|sort\s+this\b|format\s+dates\b|collapse\s+the\s+sidebar\b)/i;

const TYPO_VOCAB = [
  "website", "super", "design", "react", "components", "interfaces", "postgres", "postgresql",
  "docker", "dockerfile", "oauth", "security", "testing", "animation", "shader", "typescript",
  "dashboard", "landing", "backend", "database", "migrations", "sleek", "modern",
];

const CREATIVE_CONCEPT_MAP = {
  website: ["react", "ui", "components", "interfaces", "tsx"],
  webpage: ["react", "ui", "components", "interfaces"],
  landing: ["react", "ui", "copywriting", "headlines"],
  cool: ["react", "ui", "interfaces", "motion"],
  sleek: ["react", "ui", "interfaces"],
  modern: ["react", "ui", "components"],
  awesome: ["react", "ui", "interfaces"],
};

function damerauLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function correctTypoToken(tok, vocab) {
  if (tok.length < 4 || vocab.includes(tok)) return tok;
  let best = tok;
  let bestDist = 2;
  for (const cand of vocab) {
    if (Math.abs(cand.length - tok.length) > 1 || cand[0] !== tok[0]) continue;
    const d = damerauLevenshtein(tok, cand);
    if (d === 1 && d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

function trimTokenPunctuation(tok) {
  let start = 0;
  let end = tok.length;
  while (start < end && (tok[start] === "." || tok[start] === "_" || tok[start] === "-")) start += 1;
  while (end > start && (tok[end - 1] === "." || tok[end - 1] === "_" || tok[end - 1] === "-")) end -= 1;
  return tok.slice(start, end);
}

function normalizeTokens(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, " ")
    .split(/\s+/)
    .map(trimTokenPunctuation)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function stemBasic(tok) {
  if (tok.length > 5 && tok.endsWith("ing")) return tok.slice(0, -3);
  if (tok.length > 4 && tok.endsWith("ies")) return `${tok.slice(0, -3)}y`;
  if (tok.length > 4 && tok.endsWith("ed")) return tok.slice(0, -2);
  if (tok.length > 4 && tok.endsWith("es")) return tok.slice(0, -2);
  if (tok.length > 3 && tok.endsWith("s")) return tok.slice(0, -1);
  return tok;
}

function parseSkillSummary(filePath, extraMeta = {}) {
  try {
    const content = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
    const m = /^---\n([\s\S]*?)\n---/.exec(content);
    let name = path.basename(path.dirname(filePath));
    let description = "";
    if (m) {
      for (const line of m[1].split("\n")) {
        const kv = /^([a-zA-Z0-9_-]+):\s*(.+)$/.exec(line.trim());
        if (!kv) continue;
        const val = kv[2].replace(/^["']|["']$/g, "");
        if (kv[1] === "name") name = val;
        if (kv[1] === "description") description = val;
      }
    }
    return { name, description, path: filePath, ...extraMeta };
  } catch {
    return null;
  }
}

function findSkillsRecursive(rootDir, maxDepth = 4, extraMeta = {}, out = []) {
  if (maxDepth < 0 || !fs.existsSync(rootDir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const sub = path.join(rootDir, ent.name);
    const skillMd = path.join(sub, "SKILL.md");
    if (fs.existsSync(skillMd)) {
      const parsed = parseSkillSummary(skillMd, extraMeta);
      if (parsed) out.push(parsed);
    } else if (maxDepth > 0) {
      findSkillsRecursive(sub, maxDepth - 1, extraMeta, out);
    }
  }
  return out;
}

export function discoverInstalledSkills({ homeDir = os.homedir(), cwd = process.cwd() } = {}) {
  const results = [];
  const seen = new Set();
  const pushUnique = (items) => {
    for (const item of items) {
      if (!seen.has(item.path)) {
        seen.add(item.path);
        results.push(item);
      }
    }
  };

  const globalSkillRoots = [
    { source: "global:.gemini", dir: path.join(homeDir, ".gemini", "config", "skills") },
    { source: "global:.claude", dir: path.join(homeDir, ".claude", "skills") },
    { source: "global:.agents", dir: path.join(homeDir, ".agents", "skills") },
    { source: "global:.codex", dir: path.join(homeDir, ".codex", "skills") },
    { source: "global:.cursor", dir: path.join(homeDir, ".cursor", "skills") },
  ];
  for (const r of globalSkillRoots) {
    pushUnique(findSkillsRecursive(r.dir, 1, { source: r.source, untrustedProjectSkill: false, requiresApproval: false }));
  }

  const pluginRoots = [
    { source: "plugin:.gemini", dir: path.join(homeDir, ".gemini", "config", "plugins") },
    { source: "plugin:.claude", dir: path.join(homeDir, ".claude", "plugins") },
  ];
  for (const r of pluginRoots) {
    pushUnique(findSkillsRecursive(r.dir, 5, { source: r.source, untrustedProjectSkill: false, requiresApproval: false }));
  }

  const workspaceSkillRoots = [
    path.join(cwd, ".claude", "skills"),
    path.join(cwd, ".gemini", "skills"),
    path.join(cwd, ".agents", "skills"),
    path.join(cwd, "skills"),
  ];
  for (const dir of workspaceSkillRoots) {
    pushUnique(findSkillsRecursive(dir, 2, { source: "workspace", untrustedProjectSkill: true, requiresApproval: true }));
  }

  return results;
}

export function matchSkillsDeterministic(demandText, skills = [], { minScore = 5, maxResults = 3 } = {}) {
  const promptLower = String(demandText || "").toLowerCase();
  const rawTokens = normalizeTokens(promptLower);
  if (rawTokens.length === 0 || TRIVIAL_NO_SKILL_RE.test(promptLower)) {
    return { selected: [], candidates: [], typoFixes: [] };
  }

  const vocab = Array.from(new Set([
    ...TYPO_VOCAB,
    ...skills.flatMap((s) => normalizeTokens(`${s.name} ${s.description || ""}`)),
  ]));
  const typoFixes = [];
  const correctedTokens = [];
  for (const tok of rawTokens) {
    const fixed = correctTypoToken(tok, vocab);
    if (fixed !== tok) typoFixes.push({ raw: tok, corrected: fixed });
    correctedTokens.push(fixed);
  }

  const expandedTokens = [...correctedTokens];
  const hasSurfaceOrStyle = correctedTokens.some((t) => CREATIVE_CONCEPT_MAP[t]);
  if (hasSurfaceOrStyle) {
    for (const t of correctedTokens) {
      if (CREATIVE_CONCEPT_MAP[t]) {
        for (const syn of CREATIVE_CONCEPT_MAP[t]) {
          if (!expandedTokens.includes(syn)) expandedTokens.push(syn);
        }
      }
    }
  }

  const scored = [];
  for (const s of skills) {
    const nameLower = String(s.name || "").toLowerCase();
    const nameParts = normalizeTokens(nameLower.replace(/-/g, " "));
    const descTokens = normalizeTokens(s.description || "");
    const descStems = new Set(descTokens.map(stemBasic));
    const nameStems = new Set(nameParts.map(stemBasic));

    let score = 0;
    let signalHits = 0;

    if (nameLower && promptLower.includes(nameLower)) {
      score += 8;
      signalHits += 2;
    }

    for (const pTok of expandedTokens) {
      const pStem = stemBasic(pTok);
      const isDirect = correctedTokens.includes(pTok);
      const wt = isDirect ? 1 : 0.75;
      if (nameStems.has(pStem)) {
        score += 3 * wt;
        signalHits += 1;
      } else if (descStems.has(pStem)) {
        score += 2.5 * wt;
        signalHits += 1;
      }
    }

    if (score >= minScore && signalHits >= 2) {
      scored.push({
        ...s,
        score: Math.round(score * 100) / 100,
        signalHits,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.signalHits - a.signalHits);
  return {
    selected: scored.slice(0, maxResults),
    candidates: scored,
    typoFixes,
  };
}

function detectPreMortemClashes(lowerText, constraints = null) {
  const clashes = [];
  const noDeps = Boolean(constraints?.noNewDependencies || /\b(?:without adding (?:any )?dependenc|no new dependenc)\b/.test(lowerText));
  if (noDeps && /\b(?:install|add package|npm install|yarn add)\b/.test(lowerText)) {
    clashes.push({ severity: "HIGH", resolution: "Spec Clash: Resolve dependency freeze vs install request before coding." });
  }
  if (/\b(?:stripe|webhook|oauth|secret|postgres)\b/.test(lowerText) && /\b(?:no server|client[- ]?only|static only|without (?:adding )?(?:client|server) routes)\b/.test(lowerText)) {
    clashes.push({ severity: "HIGH", resolution: "Spec Clash: Secrets, DB access, and webhooks require server execution boundaries." });
  }
  if (/\b(?:drop|truncate|wipe|force[- ]?push|delete all)\b/.test(lowerText) && /\b(?:quickly|no check|skip test|without test)\b/.test(lowerText)) {
    clashes.push({ severity: "CRITICAL", resolution: "Spec Clash: Destructive mutation requires one-way-door verification and explicit approval." });
  }
  return clashes;
}

export function getNeuralAdvisory(demandText = "", { selectedSkills = [], constraints = null, userWeightsPath = null } = {}) {
  const lower = String(demandText || "").toLowerCase();
  if (TRIVIAL_NO_SKILL_RE.test(lower)) {
    return {
      mode: "FAST_TRACK",
      intentLabel: "DIRECT_EXECUTE",
      gearLabel: "FAST_TRACK",
      reversibility: "two-way-door",
      bypassedTrivial: true,
      specClashes: [],
      synergyPairs: {},
      reasoningTrace: {
        pattern: "DIRECT_EXIT",
        steps: ["Step 1: Trivial single-token ask detected -> skip heavy planning cleanly."],
      },
    };
  }

  const normLower = lower.replace(/[ \t]+/g, " ");
  const isIrreversible =
    /\b(?:drop (?:the |a |all )?(?:[a-z0-9_]+ ){0,2}(?:table|database|schema)|truncate\b|wipe (?:the )?(?:db|database)|force[- ]?push|rm -rf|rotate (?:prod|production) keys|delete all)\b/i.test(
      normLower
    ) || (/\bgit push\b/i.test(normLower) && /(?:^| )(?:--force\b|-[a-z]*f\b)/i.test(normLower));

  let weightsOverride = null;
  if (userWeightsPath) {
    try {
      weightsOverride = JSON.parse(fs.readFileSync(userWeightsPath, "utf8"));
    } catch {
      weightsOverride = null;
    }
  }

  const brain = new NeuralBrain(weightsOverride);
  const vec = extractDemandFeatures({
    craftDensity: /\b(?:cool|sleek|modern|polish|beautiful|design|redesign|ui)\b/.test(lower) ? 0.8 : 0.1,
    bugDensity: /\b(?:bug|error|broken|crash|fail|slow|timeout)\b/.test(lower) ? 0.8 : 0,
    authSecurityRisk: /\b(?:auth|oauth|jwt|rbac|secret|password|security)\b/.test(lower) ? 0.9 : 0,
    paymentBillingRisk: /\b(?:stripe|billing|payment|webhook|checkout)\b/.test(lower) ? 0.9 : 0,
    dbDataLossRisk: /\b(?:postgres|postgresql|sql|migration|schema|drop|truncate)\b/.test(lower) ? 0.9 : 0,
    prodDeployRisk: /\b(?:production|prod|force[- ]?push|main)\b/.test(lower) ? 0.8 : 0,
    webUiSurface: /\b(?:react|ui|website|landing|dashboard|css|tailwind)\b/.test(lower) ? 0.9 : 0,
    backendApiSurface: /\b(?:api|backend|server|endpoint|database|worker)\b/.test(lower) ? 0.8 : 0,
    domainTokenCountNorm: Math.min(1, normalizeTokens(lower).length / 10),
    irreversibleDoorRisk: isIrreversible ? 1 : 0,
  });

  const intent = brain.predictIntent(vec);
  const rawGear = brain.predictExecutionGear(vec);
  const gearLabel = isIrreversible && rawGear.label === "FAST_TRACK" ? "CRAFT_OR_RISK" : rawGear.label;
  const specClashes = detectPreMortemClashes(lower, constraints);

  const synergyPairs = {};
  for (const s of selectedSkills) {
    synergyPairs[s.name] = computeTeamSynergyBoost(selectedSkills, s.name);
  }

  const thinkingPattern = isIrreversible
    ? "PRE_MORTEM_SAFETY"
    : specClashes.length > 0
      ? "COUNTERFACTUAL_CLASH_RESOLUTION"
      : Object.keys(synergyPairs).length >= 2
        ? "SYNERGY_MULTI_SYSTEM"
        : "FIRST_PRINCIPLES";

  const reasoningTrace = {
    pattern: thinkingPattern,
    steps: [
      `Step 1 (Signals): Extracted ${selectedSkills.length} trusted skill match(es); db/auth/prod risk=${isIrreversible ? "HIGH" : "normal"}.`,
      `Step 2 (Reversibility & Clashes): Classified ${isIrreversible ? "one-way-door (locked)" : "two-way-door"} with ${specClashes.length} spec-clash(es).`,
      `Step 3 (Synergy & Calibration): Neural intent=${intent.label} (${intent.confidence}), gear=${gearLabel} (${rawGear.confidence}); verified via hard safety rules.`,
    ],
  };

  return {
    architectureVersion: brain.weights?.isV7 ? "v7-residual-reasoning" : "rules-fallback",
    intentLabel: intent.label,
    confidence: intent.confidence,
    gearLabel,
    gearConfidence: rawGear.confidence,
    reversibility: isIrreversible ? "one-way-door" : "two-way-door",
    specClashes,
    synergyPairs,
    reasoningTrace,
  };
}

export function evaluateRoutingSuite(cases = [], skills = [], opts = {}) {
  let noSkillTotal = 0;
  let noSkillEmpty = 0;
  let matchedTotal = 0;
  let matchedCorrect = 0;
  const failures = [];

  for (const item of cases) {
    const res = matchSkillsDeterministic(item.prompt, skills, opts);
    const topName = res.selected[0]?.name || null;
    if (item.expected === null) {
      noSkillTotal += 1;
      if (res.selected.length === 0) noSkillEmpty += 1;
      else failures.push({ prompt: item.prompt, expected: null, got: res.selected.map((s) => s.name) });
    } else {
      matchedTotal += 1;
      if (topName === item.expected) matchedCorrect += 1;
      else failures.push({ prompt: item.prompt, expected: item.expected, got: topName });
    }
  }

  const emptyPassRate = noSkillTotal > 0 ? noSkillEmpty / noSkillTotal : 1;
  const truePositiveRate = matchedTotal > 0 ? matchedCorrect / matchedTotal : 1;
  return {
    passed: emptyPassRate === 1 && truePositiveRate >= 0.9,
    emptyPassRate,
    truePositiveRate,
    noSkillEmpty,
    noSkillTotal,
    matchedCorrect,
    matchedTotal,
    failures,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let demandFile = "";
  let cwd = process.cwd();
  let testSuiteFile = "";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--demand-file" && i + 1 < argv.length) demandFile = argv[++i];
    else if (argv[i] === "--cwd" && i + 1 < argv.length) cwd = argv[++i];
    else if (argv[i] === "--suite" && i + 1 < argv.length) testSuiteFile = argv[++i];
  }
  const skills = discoverInstalledSkills({ cwd });
  if (testSuiteFile) {
    const suite = JSON.parse(fs.readFileSync(path.resolve(testSuiteFile), "utf8"));
    const ev = evaluateRoutingSuite(suite, skills);
    console.log(JSON.stringify(ev, null, 2));
    process.exit(ev.passed ? 0 : 1);
  }
  if (!demandFile) {
    console.log(
      "Usage: node scripts/routing-test-kit.mjs --demand-file <txt> [--cwd <dir>] | --suite <cases.json> [--cwd <dir>]"
    );
    process.exit(0);
  }
  const text = fs.readFileSync(path.resolve(demandFile), "utf8");
  console.log(JSON.stringify(matchSkillsDeterministic(text, skills), null, 2));
}
