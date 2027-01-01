/**
 * V6 Cognitive Thinking Engine:
 * - Negation & protected-invariant scope parsing ("without breaking X")
 * - Reference-vibe expansion ("like Linear / Stripe / Apple") & raw stack-trace panic triage
 * - 5-pattern cognitive router + Dynamic Thinking Effort + One-Way/Two-Way Door classifier
 * - Counterfactual spec-clash simulator, vibe-repo forensics, & cached PATH binary probe
 */

import fs from "node:fs";
import path from "node:path";

const NEGATION_CLAUSE_RE =
  /\b(?:(?:without\s+(?:breaking|touching|changing|altering|modifying|affecting|disturbing|messing\s+with)|don't\s+(?:touch|break|change|modify|alter)|do\s+not\s+(?:touch|break|change|modify|alter)|never\s+(?:touch|break|change|modify)|no\s+changes\s+to|hands\s+off|except(?:\s+for)?|preserve)\s+([^.,;\n]+)|(?:keep\s+([a-z0-9_,-]+(?:\s+[a-z0-9_,-]+){0,12})\s+(?:working|intact)|leave\s+([a-z0-9_,-]+(?:\s+[a-z0-9_,-]+){0,12})\s+alone))\b/gi;

const CLAUSE_SPLIT_VERBS_RE =
  /\s(?:then|please|just|instead|refactor|implement|redesign|migrate|deploy|optimize|cleanup|create|add|update|fix|build|make|style|change|convert|move|remove|delete)(?=\s[a-z0-9])/i;

const SHORT_PROTECTED_RE = /^(?:db|ui|ux|ci|cd|s3|go|ai|ts|js|io|ip|os|pr)$/i;

const STACK_PATTERNS = [
  ["hydration", /\b(hydration\s+failed|did\s+not\s+match|text\s+content\s+does\s+not\s+match)\b/i],
  ["cors", /\b(cors\s+policy|access-control-allow-origin|blocked\s+by\s+cors)\b/i],
  ["typeerror", /\b(typeerror|cannot\s+read\s+propert|is\s+not\s+a\s+function|undefined\s+is\s+not)\b/i],
  ["module-not-found", /\b(module\s+not\s+found|cannot\s+find\s+module|err_module_not_found)\b/i],
  ["db-connection", /\b(econnrefused|prismaclient|relation\s+"[^"]+"\s+does\s+not\s+exist|syntax\s+error\s+at\s+or\s+near)\b/i],
  ["http-auth-or-server", /\b(401\s+unauthorized|403\s+forbidden|500\s+internal\s+server|502\s+bad\s+gateway)\b/i],
];

const PANIC_RE = /\b(same\s+error|still\s+broken|keeps\s+breaking|nothing\s+works|wtf|broken\s+again|doesn't\s+work\s+at\s+all)\b/i;

const VIBE_REFERENCE_MAP = [
  { id: "linear", re: /\blinear\b/i, facets: ["dark-surface-hierarchy", "command-palette", "keyboard-first-ui"] },
  { id: "notion", re: /\bnotion\b/i, facets: ["clean-editor-ui", "sidebar-navigation", "fast-optimistic-state"] },
  { id: "stripe", re: /\bstripe\b/i, facets: ["idempotent-webhooks", "server-only-secrets", "checkout-session"] },
  { id: "apple", re: /\b(apple|liquid\s+glass|macos)\b/i, facets: ["liquid-glass", "dimensional-precision", "spring-motion"] },
  { id: "spotify", re: /\bspotify\b/i, facets: ["dark-media-player", "audio-playback-controls", "fluid-motion"] },
  { id: "vercel", re: /\bvercel\b/i, facets: ["swiss-monochrome-contrast", "edge-ready-ssr", "clean-typography"] },
];

const IRREVERSIBLE_RE =
  /\b(drop\s+table|drop\s+column|delete\s+all|truncate|force[- ]reset|migrate\s+auth|jwt\s+secret|billing\s+webhook|breaking\s+api|rename\s+primary|production\s+deploy|push\s+to\s+prod)\b/i;

const BINARY_PROBE_CACHE = new Map();

export function extractProtectedInvariants(rawText = "") {
  const text = rawText || "";
  const protectedTerms = [];
  const regressionGuards = [];
  let stripped = text;

  NEGATION_CLAUSE_RE.lastIndex = 0;
  let match;
  while ((match = NEGATION_CLAUSE_RE.exec(text)) !== null) {
    const isFramedKeepLeave = Boolean(match[2] || match[3]);
    const rawClause = (match[1] || match[2] || match[3] || "").trim();
    if (!rawClause) continue;
    const splitIdx = isFramedKeepLeave ? -1 : rawClause.search(CLAUSE_SPLIT_VERBS_RE);
    const phrase = (splitIdx > 0 ? rawClause.slice(0, splitIdx) : rawClause).trim();
    const consumedSegment =
      splitIdx > 0 ? match[0].slice(0, match[0].length - rawClause.length + splitIdx) : match[0];
    const rawTokens = phrase.split(/[\s,/]+/).filter(Boolean);
    for (const rawTok of rawTokens) {
      const t = rawTok.toLowerCase();
      if (/^(and|the|for|our|existing|all|that|this|with|or)$/.test(t)) continue;
      if (t.length >= 3 || SHORT_PROTECTED_RE.test(t) || /^[A-Z0-9]{2}$/.test(rawTok)) {
        if (!protectedTerms.includes(t)) protectedTerms.push(t);
      }
    }
    regressionGuards.push(`Preserve '${phrase}' — run regression verification before finishing.`);
    stripped = stripped.replace(consumedSegment, " ");
  }

  return {
    protectedTerms,
    strippedPositiveText: stripped.replace(/\s+/g, " ").trim(),
    regressionGuards,
  };
}

export function triageStackTraceAndVibe(rawText = "") {
  const text = rawText || "";
  const errorClasses = [];
  for (let i = 0; i < STACK_PATTERNS.length; i += 1) {
    const [cls, re] = STACK_PATTERNS[i];
    if (re.test(text)) errorClasses.push(cls);
  }
  const hasStackFrames = /\bat\s+[A-Za-z0-9_.$<>]+\s+\([^)]+:\d+:\d+\)/.test(text) || /\btraceback\b/i.test(text);
  const hasStackTrace = errorClasses.length > 0 || hasStackFrames;
  const isPanicLoop = PANIC_RE.test(text);

  const vibeReferences = [];
  const expandedFacets = [];
  for (const v of VIBE_REFERENCE_MAP) {
    if (v.re.test(text)) {
      vibeReferences.push(v.id);
      for (const f of v.facets) {
        if (!expandedFacets.includes(f)) expandedFacets.push(f);
      }
    }
  }

  const hasAppOrUiAsk = /\b(app|saas|dashboard|website|site|landing|ui|build|create|make)\b/i.test(text);
  const vibePolishDefaults =
    hasAppOrUiAsk && !hasStackTrace
      ? ["loading-empty-error-states", "responsive-mobile-viewport", "env-example-and-secret-hygiene"]
      : [];

  return {
    hasStackTrace,
    isPanicLoop,
    scopeLock: hasStackTrace && isPanicLoop,
    errorClasses,
    vibeReferences,
    expandedFacets,
    vibePolishDefaults,
  };
}

export function classifyCognitivePattern({
  demandText = "",
  demandAnalysis = {},
  complexity = {},
  vibeTriage = {},
  invariants = {},
}) {
  const hay = `${demandText} ${(complexity.activeClusters || []).join(" ")}`.toLowerCase();
  const isOneWayDoor = IRREVERSIBLE_RE.test(hay) || (complexity.activeClusters || []).includes("databaseMigrations");
  const isAuthOrBilling =
    (complexity.activeClusters || []).includes("authSecurity") ||
    /\b(auth|rbac|oauth|jwt|stripe|payment|billing|webhook|secret)\b/i.test(hay);

  let pattern = "FIRST_PRINCIPLES_CONTRACT";
  if (vibeTriage.hasStackTrace || (complexity.activeClusters || []).includes("debuggingRace") || /\b(bug|fix|crash|error|slow|flak)\b/i.test(hay)) {
    pattern = "BISECT_CAUSAL_TRACE";
  } else if (isOneWayDoor || isAuthOrBilling || /\b(deploy|prod|security)\b/i.test(hay)) {
    pattern = "INVERT_PREMORTEM";
  } else if (complexity.isComplexProject) {
    pattern = "CONTRACT_DAG_DECOMPOSITION";
  } else if (demandAnalysis.intentMode === "PROACTIVE_CRAFT_ELEVATION" || demandAnalysis.clarity === "HIGH_FOG") {
    pattern = "DIVERGENT_CONVERGENT_COUNCIL";
  }

  let thinkingEffort = "medium";
  if (complexity.isComplexProject || (isOneWayDoor && isAuthOrBilling)) thinkingEffort = "max";
  else if (isOneWayDoor || isAuthOrBilling || vibeTriage.hasStackTrace || pattern === "DIVERGENT_CONVERGENT_COUNCIL") thinkingEffort = "high";
  else if (demandAnalysis.clarity === "CLEAR" && (complexity.activeClusters || []).length <= 1) thinkingEffort = "low";

  const secondOrderConsequences = [];
  if (isOneWayDoor) secondOrderConsequences.push("Schema/API change cannot be trivially reverted; enforce additive two-phase rollout and backup snapshot.");
  if (isAuthOrBilling) secondOrderConsequences.push("Auth/billing mutation can cause privilege bypass or double charges; verify IDOR ownership and idempotency keys.");
  if ((invariants.protectedTerms || []).length > 0) {
    secondOrderConsequences.push(`Protected areas (${invariants.protectedTerms.join(", ")}) must remain untouched except regression tests.`);
  }
  if (secondOrderConsequences.length === 0 && (complexity.activeClusters || []).length >= 2) {
    secondOrderConsequences.push("Cross-module edits risk subtle interface drift; freeze shared contracts before parallel changes.");
  }

  const lateralSynthesis =
    pattern === "DIVERGENT_CONVERGENT_COUNCIL"
      ? ["Pair intentional typography + micro-interaction restraint + distinct surface depth instead of generic gradient templates."]
      : [];

  return {
    pattern,
    thinkingEffort,
    reversibility: isOneWayDoor ? "one-way-door" : "two-way-door",
    decisionMatrix: {
      weights: { correctness: 0.35, security: 0.25, reversibility: 0.2, simplicity: 0.12, speed: 0.08 },
      autoCommitSafe: !isOneWayDoor && !isAuthOrBilling,
    },
    secondOrderConsequences,
    lateralSynthesis,
  };
}

export function simulateSpecClashes({ workspaceSignals = {}, selectedSkills = [], demandText = "" }) {
  const tags = new Set((workspaceSignals.detectedTags || []).map((t) => t.toLowerCase()));
  const skillNames = new Set((selectedSkills || []).map((s) => (s.nameLower || s.name || "").toLowerCase()));
  const hay = `${demandText} ${Array.from(tags).join(" ")}`.toLowerCase();
  const clashes = [];

  if ((tags.has("nextjs") || /\bnext\.?js\b/i.test(hay)) && (skillNames.has("gsap") || skillNames.has("threejs") || skillNames.has("canvas-ui"))) {
    clashes.push({
      id: "rsc-dom-motion",
      severity: "HIGH",
      resolution: "Isolate interactive motion/WebGL hooks inside 'use client' leaf components with useEffect/matchMedia cleanup.",
    });
  }

  if ((tags.has("cloudflare") || /\bedge\s+runtime|workers\b/i.test(hay)) && (skillNames.has("prisma-patterns") || /\bprisma|postgres\b/i.test(hay))) {
    clashes.push({
      id: "edge-tcp-orm",
      severity: "HIGH",
      resolution: "Use Hyperdrive or HTTP/edge-compatible driver adapter rather than raw TCP pools inside Edge Workers.",
    });
  }

  if (/\boutput:\s*['"]export['"]|static\s+export\b/i.test(hay) && /\bmiddleware|oauth|webhook\b/i.test(hay)) {
    clashes.push({
      id: "static-export-server",
      severity: "HIGH",
      resolution: "Static HTML export strips server middleware/webhooks; host API auth routes separately or remove static export.",
    });
  }

  return clashes;
}

export function analyzeVibeRepoForensics(cwd, opts = {}) {
  const maxFiles = opts.maxFiles || 80;
  const smells = [];
  if (!cwd || !fs.existsSync(cwd)) return { smells };

  const hasEnv = fs.existsSync(path.join(cwd, ".env")) || fs.existsSync(path.join(cwd, ".env.local"));
  const hasEnvExample = fs.existsSync(path.join(cwd, ".env.example")) || fs.existsSync(path.join(cwd, ".env.template"));
  if (hasEnv && !hasEnvExample) {
    smells.push({ code: "MISSING_ENV_EXAMPLE", file: ".env", detail: "Found .env without .env.example template." });
  }

  let scanned = 0;
  const scanDir = (dir, depth = 0) => {
    if (depth > 2 || scanned >= maxFiles) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      if (scanned >= maxFiles) break;
      if (ent.isDirectory()) {
        if (/^(node_modules|\.git|dist|build|\.next|\.cache)$/i.test(ent.name)) continue;
        scanDir(path.join(dir, ent.name), depth + 1);
      } else if (ent.isFile() && /\.(ts|tsx|js|jsx|mjs|py)$/i.test(ent.name)) {
        scanned += 1;
        const fp = path.join(dir, ent.name);
        let fd = null;
        try {
          fd = fs.openSync(fp, "r");
          const st = fs.fstatSync(fd);
          if (st.size > 512000) continue;
          const text = fs.readFileSync(fd, "utf8");
          if (st.size > 6000) {
            const lineCount = text.split("\n").length;
            if (lineCount > 400) {
              smells.push({ code: "GOD_FILE", file: path.relative(cwd, fp), detail: `${lineCount} lines — split before modifying.` });
            }
          }
          if (/NEXT_PUBLIC_[A-Z0-9_]*(SECRET|KEY|TOKEN|PRIVATE)/i.test(text) || /\bsk_live_[A-Za-z0-9]+/.test(text)) {
            smells.push({ code: "CLIENT_SECRET_ENV", file: path.relative(cwd, fp), detail: "Potential secret/key exposed in client-visible bundle." });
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

  scanDir(cwd, 0);
  return { smells };
}

export function probeLocalBinaries(names = []) {
  const pathEnv = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const isWin = process.platform === "win32";
  const exts = isWin ? (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";") : [""];
  const out = {};

  for (const raw of names) {
    const bin = (raw || "").trim();
    if (!bin) continue;
    if (BINARY_PROBE_CACHE.has(bin)) {
      out[bin] = BINARY_PROBE_CACHE.get(bin);
      continue;
    }
    let resolved = null;
    for (const dir of pathEnv) {
      for (const ext of exts) {
        const candidate = path.join(dir, isWin && !bin.includes(".") ? `${bin}${ext}` : bin);
        try {
          if (fs.statSync(candidate).isFile()) {
            resolved = candidate;
            break;
          }
        } catch {
          // Continue searching PATH
        }
      }
      if (resolved) break;
    }
    const info = { available: Boolean(resolved), path: resolved };
    if (BINARY_PROBE_CACHE.size >= 128) BINARY_PROBE_CACHE.clear();
    BINARY_PROBE_CACHE.set(bin, info);
    out[bin] = info;
  }
  return out;
}

export function runThinkingEngine({
  demandText = "",
  cwd = "",
  workspaceSignals = {},
  demandAnalysis = {},
  selectedSkills = [],
  complexity = {},
  deepForensics = false,
  requiredBins = [],
}) {
  const invariants = extractProtectedInvariants(demandText);
  const vibeTriage = triageStackTraceAndVibe(demandText);
  const cognitive = classifyCognitivePattern({ demandText, demandAnalysis, complexity, vibeTriage, invariants });
  const specClashes = simulateSpecClashes({ workspaceSignals, selectedSkills, demandText });
  const forensics = deepForensics ? analyzeVibeRepoForensics(cwd) : { smells: [] };
  const binaryPreflight = requiredBins.length > 0 ? probeLocalBinaries(requiredBins) : {};

  return {
    invariants,
    vibeTriage,
    cognitive,
    specClashes,
    forensics,
    binaryPreflight,
  };
}
