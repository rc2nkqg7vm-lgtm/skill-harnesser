#!/usr/bin/env node
/**
 * Cross-platform local capability discovery and intelligence engine for skill-harnesser.
 * Indexes skills, conditional rules, and specialist agents across workspace, global,
 * plugin, and built-in Antigravity roots in precedence order, detects workspace stack
 * signals, expands demand symptoms into concepts, and supports multi-facet deduped search
 * plus deep --inspect briefs.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { computeContentHash, loadValidatedCache, loadValidatedCacheAsync, saveBinaryCache } from "./index-cache.mjs";
import { parseCursorMdc } from "./runtime-adapter.mjs";

const WORKSPACE_SKILL_DIRS = [
  [".agents", "skills"],
  [".agent", "skills"],
  ["_agents", "skills"],
  ["_agent", "skills"],
  [".claude", "skills"],
  [".gemini", "skills"],
  [".codex", "skills"],
  [".opencode", "skills"],
  [".cursor", "skills"],
];

const WORKSPACE_RULE_DIRS = [
  [".agents", "rules"],
  [".agent", "rules"],
  [".claude", "rules"],
  [".gemini", "rules"],
  [".cursor", "rules"],
  [".windsurf", "rules"],
];

const WORKSPACE_AGENT_DIRS = [
  [".agents", "agents"],
  [".claude", "agents"],
];

const SKILL_ASSET_DIRS = ["references", "scripts", "examples", "resources", "docs"];

const CONCEPT_MAP = {
  slow: ["performance", "optimize", "profiling", "latency", "lcp", "query", "cache"],
  sluggish: ["performance", "optimize", "profiling", "lcp", "latency"],
  fast: ["performance", "optimize", "cache"],
  flaky: ["debug", "diagnose", "bug", "race", "test", "systematic"],
  intermittent: ["debug", "diagnose", "bug", "race"],
  broken: ["debug", "diagnose", "bug", "systematic", "troubleshooting"],
  fail: ["debug", "diagnose", "bug", "error"],
  crash: ["debug", "diagnose", "bug", "error"],
  harden: ["security", "owasp", "audit", "auth", "secrets", "csrf"],
  hardening: ["security", "owasp", "audit", "auth", "secrets"],
  safe: ["security", "verification", "audit", "data-loss"],
  secure: ["security", "owasp", "auth", "audit", "secrets"],
  auth: ["security", "authentication", "session", "owasp"],
  login: ["auth", "session", "cookie", "security"],
  logout: ["auth", "session", "cookie", "cache"],
  launch: ["production", "audit", "verify", "verification", "deploy", "pre-launch"],
  ship: ["production", "audit", "verify", "verification", "deploy", "review"],
  release: ["production", "audit", "verify", "verification", "deploy"],
  prod: ["production", "audit", "verify", "security"],
  messy: ["refactor", "simplifier", "architecture", "codebase-design", "cleanup"],
  cleanup: ["refactor", "simplifier", "dead", "codebase-design"],
  clean: ["refactor", "simplifier", "cleanup", "dead", "code-review", "coding-standards"],
  cleanly: ["refactor", "simplifier", "cleanup", "dead", "code-review", "coding-standards"],
  refactor: ["simplifier", "cleanup", "dead", "architecture", "code-review", "coding-standards"],
  debt: ["refactor", "simplifier", "architecture", "codebase-design"],
  migrate: ["migration", "migrations", "upgrade", "database"],
  ambiguous: ["brainstorm", "grilling", "plan", "wayfinder", "domain-modeling"],
  unclear: ["brainstorm", "grilling", "plan", "domain-modeling"],
  vague: ["brainstorm", "grilling", "plan", "domain-modeling"],
  design: ["architecture", "brainstorm", "codebase-design", "domain-modeling", "ui"],
  ui: ["frontend", "design", "accessibility", "a11y", "react", "css", "responsive", "shadcn", "unslop", "impeccable"],
  dark: ["frontend", "design", "ui", "css", "react", "theme"],
  theme: ["frontend", "design", "ui", "css", "react"],
  toggle: ["frontend", "ui", "react", "state", "accessibility"],
  ugly: ["frontend", "design", "ui", "a11y", "unslop", "impeccable"],
  website: ["frontend", "design", "ui", "web", "react", "css", "motion", "unslop", "impeccable", "shadcn"],
  webpage: ["frontend", "design", "ui", "web", "react", "css"],
  cool: ["design", "motion", "animation", "spring", "frontend", "interface", "unslop", "impeccable", "gsap", "hairline", "liquid-glass"],
  awesome: ["design", "motion", "animation", "frontend", "interface", "unslop", "impeccable", "gsap"],
  stunning: ["design", "motion", "animation", "frontend", "interface", "unslop", "impeccable"],
  sleek: ["design", "motion", "animation", "frontend", "interface", "unslop", "impeccable", "liquid-glass"],
  modern: ["design", "frontend", "motion", "react", "ui", "shadcn", "impeccable"],
  smooth: ["motion", "animation", "spring", "gesture", "transitions", "gsap"],
  animated: ["motion", "animation", "spring", "animejs", "gsap", "hairline", "ascii-rest"],
  shader: ["glsl", "webgl", "webgl2", "threejs", "texture", "raymarching"],
  shaders: ["glsl", "webgl", "webgl2", "threejs", "texture", "raymarching"],
  glass: ["liquid-glass", "glassmorphism", "refraction", "webgl", "ui"],
  glassmorphism: ["liquid-glass", "glass", "refraction", "ui"],
  handwriting: ["tegaki", "calligraphy", "cursive", "stroke", "animation"],
  "3d": ["threejs", "webgl", "webgpu", "spatial", "mesh", "cloud-lab"],
  poster: ["maptoposter", "cartography", "print", "minimalist"],
  cartography: ["maptoposter", "poster", "openstreetmap"],
  pigment: ["spectral-js", "color", "kubelka-munk", "gradient", "palette"],
  color: ["spectral-js", "pigment", "palette", "gradient", "theme", "unslop"],
  pattern: ["css-doodle", "generative", "geometric", "texture", "grid"],
  patterns: ["css-doodle", "generative", "geometric", "texture", "grid"],
  pixel: ["pixelcore", "sprite", "tileset", "game", "2d"],
  cutaway: ["anatomy", "isometric", "exploded", "diagram"],
  exploded: ["anatomy", "isometric", "cutaway", "diagram"],
  diagram: ["anatomy", "dimensional-drawing", "isometric", "svg"],
  isometric: ["hairline", "dimensional-drawing", "anatomy", "svg"],
  sketch: ["looseleaf", "hand-drawn", "paper", "doodle", "shadcn"],
  ascii: ["ascii-rest", "terminal", "monospace", "animation"],
  volumetric: ["cloud-lab", "clouds", "sky", "atmosphere", "webgl2"],
  clouds: ["cloud-lab", "volumetric", "sky", "atmosphere", "weather"],
  sky: ["cloud-lab", "volumetric", "clouds", "atmosphere"],
  transition: ["react-view-transitions", "viewtransition", "motion", "animation", "gsap"],
  transitions: ["react-view-transitions", "viewtransition", "motion", "animation", "gsap"],
  viewtransition: ["react-view-transitions", "transition", "motion"],
  compound: ["composition-patterns", "react-patterns", "shadcn", "architecture"],
  guidelines: ["web-design-guidelines", "accessibility", "frontend-a11y", "a11y"],
  ux: ["web-design-guidelines", "impeccable", "unslop", "accessibility", "ui"],
  hydration: ["web-design-guidelines", "react-patterns"],
  isometric: ["dimensional-drawing", "hairline", "anatomy", "svg", "illustration"],
  pixel: ["pixelcore", "sprite", "retro", "game", "2d"],
  ascii: ["ascii-rest", "monospace", "terminal", "animation"],
  pigment: ["spectral", "color", "blending", "gradient", "paint"],
  volumetric: ["cloud-lab", "clouds", "atmosphere", "webgl2", "3d"],
  poster: ["maptoposter", "map", "cartography", "city", "design"],
  mobile: ["responsive", "flutter", "react-native", "kotlin", "swift", "ios", "android"],
  test: ["tdd", "testing", "pytest", "vitest", "e2e", "playwright"],
  unit: ["tdd", "testing", "vitest", "pytest"],
  component: ["react", "frontend", "ui", "testing"],
  docker: ["docker", "container", "dockerfile", "build", "performance"],
  python: ["python", "pytest", "debugging", "systematic-debugging"],
  keyerror: ["python", "debugging", "error", "systematic-debugging"],
  csv: ["python", "data", "parsing"],
  saas: ["stripe", "payment", "auth", "database", "postgres", "backend", "frontend"],
  stripe: ["payment", "checkout", "billing", "security", "webhook"],
  summarize: ["codebase", "onboarding", "architecture", "codemap"],
  summary: ["codebase", "onboarding", "architecture", "codemap"],
  architecture: ["codebase", "onboarding", "design", "decision"],
  monorepo: ["architecture", "codebase", "workspaces", "packages", "turbo", "ci", "change-impact"],
  microservices: ["backend", "architecture", "api", "docker", "kubernetes", "tracing", "outbox"],
  "event-driven": ["kafka", "queues", "webhook", "worker", "architecture", "retries"],
  opentelemetry: ["observability", "monitoring", "telemetry", "tracing", "metrics", "dashboard"],
  tracing: ["observability", "opentelemetry", "monitoring", "telemetry", "metrics"],
  kafka: ["queues", "outbox", "events", "worker", "retries", "idempotent"],
  outbox: ["kafka", "database", "transactions", "queues", "events"],
  canary: ["deploy", "deployment", "production", "rollback", "verification"],
  rollout: ["deploy", "deployment", "canary", "production", "rollback"],
  orchestrate: ["subagent", "workflow", "parallel", "team", "plans"],
  circular: ["architecture", "codebase-design", "refactor", "simplifier"],
  coupling: ["architecture", "codebase-design", "refactor", "simplifier"],
  rbac: ["auth", "security", "authorization", "roles"],
  "multi-tenant": ["auth", "database", "postgres", "security", "isolation"],
  ledger: ["database", "postgres", "payment", "transactions", "audit"],
  research: ["search", "docs", "literature", "scout"],
  cbse: ["cbse-project-file", "school-project-slides", "poster-chart-maker", "project-model-blueprint", "school", "ncert", "project", "aesthetic"],
  ncert: ["cbse-project-file", "school-project-slides", "poster-chart-maker", "cbse", "school"],
  icse: ["cbse-project-file", "school-project-slides", "poster-chart-maker", "school"],
  school: ["cbse-project-file", "school-project-slides", "poster-chart-maker", "project-model-blueprint", "cbse", "presentation", "poster"],
  investigatory: ["cbse-project-file", "project-model-blueprint", "cbse", "viva", "bibliography"],
  viva: ["project-model-blueprint", "school-project-slides", "cbse-project-file", "cbse"],
  scrapbook: ["cbse-project-file", "poster-chart-maker", "looseleaf", "printable", "aesthetic"],
  mindmap: ["poster-chart-maker", "diagram", "infographic", "chart"],
  infographic: ["poster-chart-maker", "diagram", "chart", "aesthetic"],
  slides: ["school-project-slides", "presentation", "ppt", "deck"],
  ppt: ["school-project-slides", "slides", "presentation", "deck"],
  pptx: ["school-project-slides", "slides", "presentation", "ppt"],
  presentation: ["school-project-slides", "slides", "ppt", "deck"],
  exhibition: ["poster-chart-maker", "project-model-blueprint", "cbse-project-file", "school"],
  placard: ["project-model-blueprint", "poster-chart-maker", "exhibition"],
};

const STACK_DETECTORS = [
  {
    tag: "cloudflare",
    files: ["wrangler.jsonc", "wrangler.json", "wrangler.toml", "cloudflare.config.ts"],
    deps: ["@cloudflare/workers-types", "@cloudflare/vitest-plugin", "wrangler", "vinext"],
    excludes: ["vercel", "netlify", "firebase", "django", "rails", "laravel", "springboot"],
  },
  {
    tag: "workers",
    files: ["wrangler.jsonc", "wrangler.json", "wrangler.toml"],
    deps: ["@cloudflare/workers-types", "wrangler", "hono"],
    excludes: [],
  },
  {
    tag: "vercel",
    files: ["vercel.json", "vercel.ts"],
    deps: ["@vercel/functions", "@vercel/flags", "vercel"],
    excludes: ["cloudflare", "netlify"],
  },
  {
    tag: "firebase",
    files: ["firebase.json", ".firebaserc"],
    deps: ["firebase", "firebase-admin", "firebase-functions"],
    excludes: ["supabase"],
  },
  {
    tag: "netlify",
    files: ["netlify.toml"],
    deps: ["@netlify/functions", "@netlify/blobs"],
    excludes: ["vercel", "cloudflare"],
  },
  {
    tag: "nextjs",
    files: ["next.config.js", "next.config.mjs", "next.config.ts"],
    deps: ["next"],
    excludes: ["nuxt", "django", "rails", "laravel"],
  },
  {
    tag: "react",
    files: [],
    deps: ["react", "react-dom"],
    excludes: ["vue", "nuxt", "angular", "flutter"],
  },
  {
    tag: "vue",
    files: ["nuxt.config.ts", "nuxt.config.js"],
    deps: ["vue", "nuxt"],
    excludes: ["react", "angular", "flutter"],
  },
  {
    tag: "typescript",
    files: ["tsconfig.json"],
    deps: ["typescript"],
    excludes: [],
  },
  {
    tag: "vitest",
    files: ["vitest.config.ts", "vitest.config.js"],
    deps: ["vitest"],
    excludes: [],
  },
  {
    tag: "playwright",
    files: ["playwright.config.ts", "playwright.config.js"],
    deps: ["@playwright/test", "playwright"],
    excludes: [],
  },
  {
    tag: "postgres",
    files: [],
    deps: ["pg", "postgres", "prisma", "drizzle-orm"],
    pyDeps: ["asyncpg", "psycopg", "psycopg2", "psycopg2-binary", "sqlmodel", "sqlalchemy"],
    excludes: ["mongodb"],
  },
  {
    tag: "python",
    files: ["pyproject.toml", "requirements.txt", "setup.py"],
    deps: [],
    excludes: ["rails", "laravel", "springboot", "golang", "rust", "quarkus", "perl", "php", "solidity", "cpp", "csharp", "fsharp", "swift", "kotlin"],
  },
  {
    tag: "fastapi",
    files: [],
    pyDeps: ["fastapi", "uvicorn", "pydantic"],
    excludes: ["django", "rails", "laravel", "springboot", "quarkus", "perl", "php"],
  },
  {
    tag: "django",
    files: ["manage.py"],
    pyDeps: ["django", "djangorestframework"],
    excludes: ["fastapi", "rails", "laravel", "springboot", "quarkus", "perl", "php"],
  },
  {
    tag: "golang",
    files: ["go.mod"],
    deps: [],
    excludes: ["python", "django", "rails", "laravel", "springboot", "quarkus", "perl", "php"],
  },
  {
    tag: "rust",
    files: ["Cargo.toml"],
    deps: [],
    excludes: ["python", "django", "rails", "laravel", "springboot", "quarkus", "perl", "php"],
  },
  {
    tag: "flutter",
    files: ["pubspec.yaml"],
    deps: [],
    excludes: ["react", "vue", "django", "rails", "laravel", "quarkus", "perl"],
  },
];

function parseArgs(argv) {
  const opts = {
    cwd: process.cwd(),
    limit: 15,
    perFacet: 5,
    facets: false,
    dedupe: false,
    detect: false,
    includeRules: false,
    includeAgents: false,
    all: false,
    json: false,
    demand: "",
    exclude: [],
    inspect: [],
    terms: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--cwd" && i + 1 < argv.length) {
      opts.cwd = path.resolve(argv[++i]);
    } else if (arg === "--demand" && i + 1 < argv.length) {
      opts.demand = argv[++i];
    } else if (arg === "--limit" && i + 1 < argv.length) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.limit = n;
    } else if (arg === "--per-facet" && i + 1 < argv.length) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.perFacet = n;
    } else if (arg === "--exclude" && i + 1 < argv.length) {
      for (const item of argv[++i].split(",")) {
        const clean = item.trim().toLowerCase();
        if (clean) opts.exclude.push(clean);
      }
    } else if (arg === "--inspect") {
      while (i + 1 < argv.length && !argv[i + 1].startsWith("-")) {
        opts.inspect.push(argv[++i].trim());
      }
    } else if (arg === "--facets") {
      opts.facets = true;
    } else if (arg === "--dedupe") {
      opts.dedupe = true;
    } else if (arg === "--detect") {
      opts.detect = true;
    } else if (arg === "--include-rules") {
      opts.includeRules = true;
    } else if (arg === "--include-agents") {
      opts.includeAgents = true;
    } else if (arg === "--all") {
      opts.all = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "-h" || arg === "--help") {
      printUsage();
      process.exit(0);
    } else if (!arg.startsWith("-")) {
      opts.terms.push(arg);
    }
  }
  return opts;
}

function printUsage() {
  console.log(
    [
      "Usage: node discover-skills.mjs [options] [terms...]",
      "",
      "Options:",
      "  --cwd <dir>          Workspace root to inspect and walk up from",
      "  --demand <text>      Parse raw/vague/typo-heavy human demand into structured facets",
      "  --detect             Fingerprint repo stack markers and boost matching ecosystems",
      "  --facets             Treat each positional argument as a separate problem facet",
      "  --per-facet <n>      Max results per facet (default: 5)",
      "  --dedupe             Prevent earlier-facet winners from repeating in later facets",
      "  --exclude <csv>      Exclude skills matching comma-separated stack/tool names",
      "  --include-rules      Also index conditional rules (workspace + plugin rules/*.md)",
      "  --include-agents     Also index specialist subagents (workspace + plugin agents/*.md)",
      "  --inspect <names...> Return headings, assets, and cross-references for named entries",
      "  --limit <n>          Max results in flat query mode (default: 15)",
      "  --all                List all unique active skills",
      "  --json               Emit structured JSON output",
    ].join("\n")
  );
}

function existsDir(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function existsFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function findAncestorDirs(startDir) {
  const ancestors = [];
  let current = path.resolve(startDir);
  while (true) {
    ancestors.push(current);
    if (existsDir(path.join(current, ".git")) || existsFile(path.join(current, ".git"))) {
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return ancestors;
}

export function detectWorkspaceSignals(cwd) {
  const rootDir = findAncestorDirs(cwd).at(-1) || path.resolve(cwd);
  const scanDirs = [path.resolve(cwd), rootDir].filter(
    (d, idx, arr) => arr.indexOf(d) === idx && existsDir(d)
  );

  const markers = new Set();
  const jsDeps = new Set();
  const verifyCmds = new Set();
  const infraSignals = new Set();
  const migrationDirs = new Set();
  const packages = [];
  const seenPkgDirs = new Set();
  let hasWorkspaceConfig = false;
  let pyText = "";

  const inspectPkgDir = (dir, isSubpackage = false) => {
    const pkgPath = path.join(dir, "package.json");
    if (existsFile(pkgPath)) {
      if (!isSubpackage) markers.add("package.json");
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        if (pkg && pkg.workspaces) hasWorkspaceConfig = true;
        for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
          if (pkg && typeof pkg[section] === "object" && pkg[section] !== null) {
            for (const dep of Object.keys(pkg[section])) {
              jsDeps.add(dep.toLowerCase());
            }
          }
        }
        if (pkg && typeof pkg.scripts === "object" && pkg.scripts !== null) {
          for (const scriptName of ["test", "build", "lint", "typecheck", "check"]) {
            const val = pkg.scripts[scriptName];
            if (typeof val === "string" && val.trim() && !/no test specified/i.test(val)) {
              if (!isSubpackage) {
                verifyCmds.add(scriptName === "test" ? "npm test" : `npm run ${scriptName}`);
              } else if (pkg.name) {
                verifyCmds.add(`npm --workspace=${pkg.name} run ${scriptName}`);
              }
            }
          }
        }
        if (isSubpackage) {
          packages.push({
            name: pkg.name || path.basename(dir),
            path: path.relative(rootDir, dir).replace(/\\/g, "/"),
            deps: Object.keys(pkg.dependencies || {}).slice(0, 12),
          });
        }
      } catch {
        // Ignore malformed package.json
      }
    } else if (isSubpackage) {
      packages.push({
        name: path.basename(dir),
        path: path.relative(rootDir, dir).replace(/\\/g, "/"),
        deps: [],
      });
    }
  };

  const dirEntrySets = new Map();
  for (const dir of scanDirs) {
    let topEntries;
    try {
      topEntries = new Set(fs.readdirSync(dir));
    } catch {
      topEntries = new Set();
    }
    dirEntrySets.set(dir, topEntries);

    if (topEntries.has("package.json")) {
      inspectPkgDir(dir, false);
    }

    for (const pyFile of ["pyproject.toml", "requirements.txt"]) {
      if (topEntries.has(pyFile)) {
        const fullPy = path.join(dir, pyFile);
        markers.add(pyFile);
        try {
          pyText += `\n${fs.readFileSync(fullPy, "utf8").toLowerCase()}`;
        } catch {
          // Ignore unreadable python manifest
        }
      }
    }

    if (topEntries.has("Cargo.toml")) verifyCmds.add("cargo test");
    if (topEntries.has("go.mod")) verifyCmds.add("go test ./...");
    if (topEntries.has("pubspec.yaml")) verifyCmds.add("flutter test");

    for (const wsFile of ["pnpm-workspace.yaml", "turbo.json", "nx.json", "lerna.json"]) {
      if (topEntries.has(wsFile)) {
        markers.add(wsFile);
        hasWorkspaceConfig = true;
      }
    }

    if (topEntries.has("Dockerfile")) infraSignals.add("Dockerfile");
    if (topEntries.has("docker-compose.yml") || topEntries.has("docker-compose.yaml")) infraSignals.add("docker-compose");
    if (topEntries.has(".github") && existsDir(path.join(dir, ".github", "workflows"))) infraSignals.add(".github/workflows");
    if (topEntries.has("terraform") && existsDir(path.join(dir, "terraform"))) infraSignals.add("terraform");
    if (topEntries.has("k8s") && existsDir(path.join(dir, "k8s"))) infraSignals.add("k8s");
    if (topEntries.has("helm") && existsDir(path.join(dir, "helm"))) infraSignals.add("helm");

    if (topEntries.has("prisma") && existsDir(path.join(dir, "prisma", "migrations"))) migrationDirs.add("prisma/migrations");
    if (topEntries.has("drizzle") && existsDir(path.join(dir, "drizzle"))) migrationDirs.add("drizzle");
    if (topEntries.has("alembic") && existsDir(path.join(dir, "alembic"))) migrationDirs.add("alembic");
    if (topEntries.has("supabase") && existsDir(path.join(dir, "supabase", "migrations"))) migrationDirs.add("supabase/migrations");
    if (topEntries.has("migrations") && existsDir(path.join(dir, "migrations"))) migrationDirs.add("migrations");
  }

  // Scan standard monorepo subdirectories (capped at 20 sub-packages to preserve <35ms warm budget)
  const rootEntries = dirEntrySets.get(rootDir) || new Set();
  for (const wsGroup of ["apps", "packages", "services", "libs"]) {
    if (!rootEntries.has(wsGroup)) continue;
    const groupDir = path.join(rootDir, wsGroup);
    if (!existsDir(groupDir)) continue;
    let subEntries = [];
    try {
      subEntries = fs.readdirSync(groupDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of subEntries) {
      if (packages.length >= 20) break;
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
      const subDir = path.join(groupDir, ent.name);
      if (seenPkgDirs.has(subDir)) continue;
      seenPkgDirs.add(subDir);
      inspectPkgDir(subDir, true);
    }
  }

  if (markers.has("pyproject.toml") || markers.has("requirements.txt")) {
    verifyCmds.add("pytest");
  }

  const detectedTags = new Set();
  const excludeCandidates = new Set();

  for (const detector of STACK_DETECTORS) {
    let matched = false;
    for (const file of detector.files || []) {
      if (scanDirs.some((dir) => dirEntrySets.get(dir)?.has(file))) {
        markers.add(file);
        matched = true;
      }
    }
    for (const dep of detector.deps || []) {
      if (jsDeps.has(dep.toLowerCase())) {
        matched = true;
      }
    }
    for (const pyDep of detector.pyDeps || []) {
      if (new RegExp(`(^|[^a-z0-9_-])${escapeRegex(pyDep)}([^a-z0-9_-]|$)`, "i").test(pyText)) {
        matched = true;
      }
    }
    if (matched) {
      detectedTags.add(detector.tag);
      for (const ex of detector.excludes || []) {
        excludeCandidates.add(ex);
      }
    }
  }

  // Never exclude a stack that was also detected in the same repo (e.g., monorepo).
  for (const tag of detectedTags) {
    excludeCandidates.delete(tag);
  }

  const repoScale =
    hasWorkspaceConfig || packages.length >= 2
      ? "monorepo"
      : packages.length === 1
        ? "multi-package"
        : "single-package";

  return {
    root: rootDir,
    repoScale,
    packageCount: packages.length,
    packages,
    infraSignals: Array.from(infraSignals).sort(),
    migrationDirs: Array.from(migrationDirs).sort(),
    markers: Array.from(markers).sort(),
    detectedTags: Array.from(detectedTags).sort(),
    suggestedExcludes: Array.from(excludeCandidates).sort(),
    verifyCommands: Array.from(verifyCmds),
  };
}

export function collectLocalRoots(cwd, options = {}) {
  const home = options.homeDir || os.homedir();
  const ancestors = findAncestorDirs(cwd);

  const skillRoots = [];
  const ruleRoots = [];
  const agentRoots = [];

  for (const dir of ancestors) {
    for (const parts of WORKSPACE_SKILL_DIRS) {
      const candidate = path.join(dir, ...parts);
      if (existsDir(candidate)) skillRoots.push({ kind: "skill", tier: "workspace", source: "workspace", dir: candidate });
    }
    for (const parts of WORKSPACE_RULE_DIRS) {
      const candidate = path.join(dir, ...parts);
      if (existsDir(candidate)) ruleRoots.push({ kind: "rule", tier: "workspace", source: "workspace", dir: candidate });
    }
    for (const parts of WORKSPACE_AGENT_DIRS) {
      const candidate = path.join(dir, ...parts);
      if (existsDir(candidate)) agentRoots.push({ kind: "agent", tier: "workspace", source: "workspace", dir: candidate });
    }
  }

  const globalSkillCandidates = [
    { source: "global:.gemini/config", dir: path.join(home, ".gemini", "config", "skills") },
    { source: "global:.agents", dir: path.join(home, ".agents", "skills") },
    { source: "global:.claude", dir: path.join(home, ".claude", "skills") },
    { source: "global:.codex", dir: path.join(home, ".codex", "skills") },
    { source: "global:.cursor", dir: path.join(home, ".cursor", "skills") },
    { source: "global:.opencode", dir: path.join(home, ".config", "opencode", "skills") },
  ];
  for (const item of globalSkillCandidates) {
    if (existsDir(item.dir)) skillRoots.push({ kind: "skill", tier: "global", source: item.source, dir: item.dir });
  }

  const globalRuleCandidates = [
    { source: "global:.cursor", dir: path.join(home, ".cursor", "rules") },
    { source: "global:.claude", dir: path.join(home, ".claude", "rules") },
  ];
  for (const item of globalRuleCandidates) {
    if (existsDir(item.dir)) ruleRoots.push({ kind: "rule", tier: "global", source: item.source, dir: item.dir });
  }

  const globalAgentCandidates = [
    { source: "global:.gemini/config", dir: path.join(home, ".gemini", "config", "agents") },
    { source: "global:.claude", dir: path.join(home, ".claude", "agents") },
  ];
  for (const item of globalAgentCandidates) {
    if (existsDir(item.dir)) agentRoots.push({ kind: "agent", tier: "global", source: item.source, dir: item.dir });
  }

  const pluginsDir = path.join(home, ".gemini", "config", "plugins");
  if (existsDir(pluginsDir)) {
    const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const pluginBase = path.join(pluginsDir, entry.name);
      const source = `plugin:${entry.name}`;
      if (existsDir(path.join(pluginBase, "skills"))) {
        skillRoots.push({ kind: "skill", tier: "plugin", source, dir: path.join(pluginBase, "skills") });
      }
      if (existsDir(path.join(pluginBase, "rules"))) {
        ruleRoots.push({ kind: "rule", tier: "plugin", source, dir: path.join(pluginBase, "rules") });
      }
      if (existsDir(path.join(pluginBase, "agents"))) {
        agentRoots.push({ kind: "agent", tier: "plugin", source, dir: path.join(pluginBase, "agents") });
      }
    }
  }

  const builtinDir = path.join(home, ".gemini", "antigravity", "builtin", "skills");
  if (existsDir(builtinDir)) {
    skillRoots.push({ kind: "skill", tier: "builtin", source: "builtin", dir: builtinDir });
  }

  return { skillRoots, ruleRoots, agentRoots };
}

function stripInlineComment(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) return trimmed;
  return trimmed.replace(/\s+#.*$/, "").trim();
}

function unquoteYaml(raw) {
  const trimmed = stripInlineComment(raw);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const inner = trimmed.slice(1, -1);
    return trimmed.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner.replace(/''/g, "'");
  }
  return trimmed;
}

export function parseFrontmatterAndBody(content) {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { frontmatter: {}, body: normalized };
  }
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    return { frontmatter: {}, body: normalized };
  }
  const block = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).replace(/^\n+/, "");
  const lines = block.split("\n");
  const frontmatter = {};

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    const rest = match[2].trim();

    if (rest === ">" || rest === ">-" || rest === "|" || rest === "|-") {
      const folded = rest.startsWith(">");
      const collected = [];
      let baseIndent = null;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (nextLine.trim() === "") {
          collected.push("");
          i += 1;
          continue;
        }
        const indentMatch = /^(\s+)(.*)$/.exec(nextLine);
        if (!indentMatch) break;
        if (baseIndent === null) baseIndent = indentMatch[1].length;
        if (indentMatch[1].length < baseIndent) break;
        collected.push(nextLine.slice(baseIndent));
        i += 1;
      }
      frontmatter[key] = folded
        ? collected.join(" ").replace(/\s+/g, " ").trim()
        : collected.join("\n").trim();
    } else if (
      (rest.startsWith('"') && !/(^|[^\\])"$/.test(rest)) ||
      (rest.startsWith("'") && !rest.endsWith("'"))
    ) {
      const quoteChar = rest[0];
      const collected = [rest];
      while (i + 1 < lines.length) {
        const nextLine = lines[++i];
        collected.push(nextLine.trim());
        if (
          quoteChar === '"'
            ? /(^|[^\\])"$/.test(nextLine.trimEnd())
            : nextLine.trimEnd().endsWith("'")
        ) {
          break;
        }
      }
      frontmatter[key] = unquoteYaml(collected.join(" "));
    } else {
      frontmatter[key] = unquoteYaml(rest);
    }
  }
  return { frontmatter, body };
}

export function parseFrontmatter(content) {
  return parseFrontmatterAndBody(content).frontmatter;
}

export function extractBodyMetadata(body) {
  const headings = [];
  const crossRefs = new Set();
  const lines = body.replace(/\r\n/g, "\n").split("\n");

  for (const line of lines) {
    const hMatch = /^#{1,3}\s+(.+)$/.exec(line.trim());
    if (hMatch) {
      headings.push(hMatch[1].trim());
    }
    const linkRe = /\[[^\]]+\]\(([^)#]+)\)/g;
    let m;
    while ((m = linkRe.exec(line)) !== null) {
      const target = m[1].trim();
      if (target && !target.startsWith("http")) crossRefs.add(target);
    }
    const codeRefRe = /`([a-z0-9]+:[a-z0-9-]+|[a-z0-9]+-[a-z0-9-]+)`/g;
    while ((m = codeRefRe.exec(line)) !== null) {
      const token = m[1];
      if (!token.startsWith("--") && token.length <= 60) {
        crossRefs.add(token);
      }
    }
  }

  return {
    headings: headings.slice(0, 20),
    crossRefs: Array.from(crossRefs).slice(0, 20),
  };
}

function listSkillAssets(skillDir) {
  return SKILL_ASSET_DIRS.filter((sub) => existsDir(path.join(skillDir, sub)));
}

function firstParagraphPreview(body) {
  const clean = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("```"));
  return clean.slice(0, 3).join(" ").slice(0, 260);
}

export function extractNegativeTriggers(text) {
  const clauses = [];
  const normalized = (text || "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  let inNegativeSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inNegativeSection) inNegativeSection = false;
      continue;
    }
    if (/^#{1,4}\s+(do not use|don't use|when not to use|not for)\b/i.test(line)) {
      inNegativeSection = true;
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      inNegativeSection = false;
      continue;
    }
    if (inNegativeSection) {
      const cleaned = line.replace(/^[-*\d.)\s]+/, "").trim();
      if (cleaned.length >= 8) clauses.push(cleaned);
      continue;
    }
    const stripped = line.replace(/\*\*|__/g, "");
    const inlineMatch = /\b(?:do\s+not\s+use|don't\s+use|not\s+for|avoid\s+(?:when|using|for))\s+(?:when|for|if)?\s*([^.;\n]+)/i.exec(stripped);
    if (inlineMatch && inlineMatch[1].trim().length >= 8) {
      clauses.push(inlineMatch[1].trim());
    }
  }

  return Array.from(new Set(clauses)).slice(0, 12);
}

function readRefTopics(skillDir) {
  if (!skillDir) return [];
  const topics = [];
  for (const sub of ["references", "docs"]) {
    const dir = path.join(skillDir, sub);
    if (!existsDir(dir)) continue;
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.toLowerCase().endsWith(".md")) {
          topics.push(f.replace(/\.md$/i, ""));
        }
      }
    } catch {
      // Ignore unreadable refs dir
    }
  }
  return topics.slice(0, 16);
}

function extractHeadingsFast(body) {
  const headings = [];
  let pos = 0;
  const normalized = body.indexOf("\r") === -1 ? body : body.replace(/\r\n/g, "\n");
  while (pos < normalized.length && headings.length < 24) {
    const nl = normalized.indexOf("\n", pos);
    const line = (nl === -1 ? normalized.slice(pos) : normalized.slice(pos, nl)).trim();
    if (line.startsWith("#")) {
      const m = /^#{1,3}\s+(.+)$/.exec(line);
      if (m) headings.push(m[1].trim());
    }
    if (nl === -1) break;
    pos = nl + 1;
  }
  return headings;
}

function parseSingleEntryFromContent(content, resolved, kind, root, statInfo = null) {
  const isMdc = resolved.filePath.toLowerCase().endsWith(".mdc");
  let fm = {};
  let body = content;
  if (isMdc) {
    const mdc = parseCursorMdc(content);
    fm = { description: mdc.description, globs: mdc.globs, alwaysApply: String(mdc.alwaysApply) };
    body = mdc.body;
  } else {
    const parsed = parseFrontmatterAndBody(content);
    fm = parsed.frontmatter;
    body = parsed.body;
  }

  const headings = extractHeadingsFast(body);
  const name = (fm.name || resolved.fallbackName).trim();
  const description = (fm.description || firstParagraphPreview(body)).trim();
  const negativeTriggers = extractNegativeTriggers(`${description}\n${body}`);
  const refTopics = resolved.baseDir ? readRefTopics(resolved.baseDir) : [];

  return {
    kind,
    name,
    description,
    userOnly: (fm["disable-model-invocation"] || "").toLowerCase() === "true",
    tier: root.tier,
    source: root.source,
    path: resolved.filePath,
    baseDir: resolved.baseDir || null,
    assets: null,
    headings,
    headingsLower: headings.join(" ").toLowerCase(),
    nameLower: name.toLowerCase(),
    nameTokens: name.toLowerCase().split(/[-_]+/),
    descLower: description.toLowerCase(),
    sourceLower: root.source.toLowerCase(),
    negativeTriggers,
    refTopics,
    bodySnippet: body.slice(0, 6000),
    mtimeMs: statInfo?.mtimeMs,
    size: statInfo?.size,
    contentHash: computeContentHash(content),
    crossRefs: null,
    overrides: [],
  };
}

function scanDirectoryEntries(roots, kind, resolveCandidate) {
  const seenPaths = new Set();
  const byKey = new Map();
  const shadowed = [];

  for (const root of roots) {
    let entries;
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const resolved = resolveCandidate(root.dir, entry);
      if (!resolved) continue;

      let realFile = resolved.filePath;
      if (entry.isSymbolicLink()) {
        try {
          realFile = fs.realpathSync(resolved.filePath);
        } catch {
          // Keep unresolved path if realpath fails
        }
      }
      if (seenPaths.has(realFile)) continue;

      let content = "";
      try {
        content = fs.readFileSync(resolved.filePath, "utf8");
      } catch {
        continue;
      }
      seenPaths.add(realFile);

      const record = parseSingleEntryFromContent(content, resolved, kind, root);
      const dedupeKey = `${kind}:${record.nameLower}`;

      if (byKey.has(dedupeKey)) {
        const active = byKey.get(dedupeKey);
        active.overrides.push({ source: record.source, path: record.path });
        shadowed.push({
          kind,
          name: record.name,
          source: record.source,
          activeSource: active.source,
        });
      } else {
        byKey.set(dedupeKey, record);
      }
    }
  }

  return { items: Array.from(byKey.values()), shadowed };
}

function hydrateEntryDetails(entry) {
  if (entry.assets === null) {
    entry.assets = entry.baseDir ? listSkillAssets(entry.baseDir) : [];
  }
  if (entry.crossRefs === null) {
    try {
      const content = fs.readFileSync(entry.path, "utf8");
      const { body } = parseFrontmatterAndBody(content);
      entry.crossRefs = extractBodyMetadata(body).crossRefs;
    } catch {
      entry.crossRefs = [];
    }
  }
  return entry;
}

function serializeEntry(entry) {
  const {
    baseDir: _baseDir,
    headingsLower: _headingsLower,
    nameLower: _nameLower,
    nameTokens: _nameTokens,
    descLower: _descLower,
    sourceLower: _sourceLower,
    ...clean
  } = entry;
  return {
    ...clean,
    assets: clean.assets || [],
    crossRefs: clean.crossRefs || [],
  };
}

export function scanSkills(roots) {
  const { items, shadowed } = scanDirectoryEntries(roots, "skill", (dir, entry) => {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) return null;
    const skillDir = path.join(dir, entry.name);
    return {
      filePath: path.join(skillDir, "SKILL.md"),
      fallbackName: entry.name,
      baseDir: skillDir,
    };
  });
  for (const item of items) {
    if (item.tier === "workspace") hydrateEntryDetails(item);
  }
  return { skills: items, shadowed };
}

function scanMarkdownFiles(roots, kind) {
  return scanDirectoryEntries(roots, kind, (dir, entry) => {
    if (!entry.isFile() && !entry.isSymbolicLink()) return null;
    const lower = entry.name.toLowerCase();
    if ((!lower.endsWith(".md") && !lower.endsWith(".mdc")) || lower === "readme.md") return null;
    return {
      filePath: path.join(dir, entry.name),
      fallbackName: entry.name.replace(/\.(md|mdc)$/i, ""),
      assets: [],
    };
  });
}

function buildEcosystemFromCacheResult(cache, allRoots, options, embedder, embedDim) {
  if (cache.hit) {
    const skills = [];
    const rules = [];
    const agents = [];
    const skillByName = new Map();
    const ruleByName = new Map();
    const agentByName = new Map();
    const shadowed = [];
    const vecByPath = new Map();

    const orderedList = cache.fastHitEntries
      ? cache.fastHitEntries
      : Array.from(cache.liveFiles.keys()).map((fp) => cache.cachedMap.get(fp)).filter(Boolean);

    for (let i = 0; i < orderedList.length; i += 1) {
      const cached = orderedList[i];
      const byName =
        cached.kind === "skill" ? skillByName : cached.kind === "rule" ? ruleByName : agentByName;
      const active = byName.get(cached.nameLower);
      if (active) {
        active.overrides.push({ source: cached.source, path: cached.path });
        shadowed.push({ kind: cached.kind, name: cached.name, source: cached.source, activeSource: active.source });
        continue;
      }
      cached.overrides = [];
      if (cached.headingsLower === undefined) {
        cached.headingsLower = cached.headings ? cached.headings.join(" ").toLowerCase() : "";
      }
      byName.set(cached.nameLower, cached);
      if (cached.kind === "skill") skills.push(cached);
      else if (cached.kind === "rule") rules.push(cached);
      else agents.push(cached);
    }

    if (embedder && cache.embeddings && options.populateVecMap !== false) {
      for (const item of skills) {
        if (item.embedIndex !== undefined) {
          const start = item.embedIndex * embedDim;
          vecByPath.set(item.path, cache.embeddings.subarray(start, start + embedDim));
        }
      }
      for (const item of rules) {
        if (item.embedIndex !== undefined) {
          const start = item.embedIndex * embedDim;
          vecByPath.set(item.path, cache.embeddings.subarray(start, start + embedDim));
        }
      }
      for (const item of agents) {
        if (item.embedIndex !== undefined) {
          const start = item.embedIndex * embedDim;
          vecByPath.set(item.path, cache.embeddings.subarray(start, start + embedDim));
        }
      }
    }

    return { skills, rules, agents, shadowed, vecByPath, embeddings: cache.embeddings, embedDim, cacheHit: true };
  }

  // Incremental rebuild: reuse valid cached entries and parse only stale/new files
  const parsedByPath = new Map();
  const vecByPath = new Map();

  for (const [filePath, cached] of cache.cachedMap.entries()) {
    parsedByPath.set(filePath, { ...cached, overrides: [] });
    if (embedder && cache.embeddings && cached.embedIndex !== undefined) {
      const start = cached.embedIndex * embedDim;
      vecByPath.set(filePath, cache.embeddings.subarray(start, start + embedDim));
    }
  }

  for (const stalePath of cache.stalePaths) {
    const statInfo = cache.liveFiles.get(stalePath);
    if (!statInfo) continue;
    let content = "";
    try {
      content = fs.readFileSync(stalePath, "utf8");
    } catch {
      continue;
    }
    const isSkill = statInfo.kind === "skill";
    const baseDir = isSkill ? path.dirname(stalePath) : null;
    const fallbackName = isSkill
      ? path.basename(baseDir)
      : path.basename(stalePath).replace(/\.(md|mdc)$/i, "");
    const rec = parseSingleEntryFromContent(
      content,
      { filePath: stalePath, fallbackName, baseDir },
      statInfo.kind,
      { tier: statInfo.tier, source: statInfo.source },
      statInfo
    );
    parsedByPath.set(stalePath, rec);
    if (embedder) {
      vecByPath.set(stalePath, embedder(rec));
    }
  }

  const toSave = [];
  const skills = [];
  const rules = [];
  const agents = [];
  const byKey = new Map();
  const shadowed = [];

  for (const filePath of cache.liveFiles.keys()) {
    const rec = parsedByPath.get(filePath);
    if (!rec) continue;
    toSave.push(rec);
    const dedupeKey = `${rec.kind}:${rec.nameLower}`;
    if (byKey.has(dedupeKey)) {
      const active = byKey.get(dedupeKey);
      active.overrides.push({ source: rec.source, path: rec.path });
      shadowed.push({ kind: rec.kind, name: rec.name, source: rec.source, activeSource: active.source });
      continue;
    }
    byKey.set(dedupeKey, rec);
    if (rec.kind === "skill") skills.push(rec);
    else if (rec.kind === "rule") rules.push(rec);
    else if (rec.kind === "agent") agents.push(rec);
  }

  let embBuf = null;
  if (embedder) {
    embBuf = new Float32Array(toSave.length * embedDim);
    const lightMeta = toSave.map((item, idx) => {
      item.embedIndex = idx;
      const vec = vecByPath.get(item.path) || embedder(item);
      embBuf.set(vec, idx * embedDim);
      const {
        bodySnippet: _b,
        baseDir: _bd,
        overrides: _o,
        assets: _a,
        crossRefs: _c,
        headingsLower: _hl,
        ...slim
      } = item;
      if (!slim.negativeTriggers?.length) delete slim.negativeTriggers;
      if (!slim.refTopics?.length) delete slim.refTopics;
      if (!slim.headings?.length) delete slim.headings;
      if (!slim.userOnly) delete slim.userOnly;
      return slim;
    });
    saveBinaryCache(options.cacheDir, lightMeta, embBuf, embedDim);
  }

  return { skills, rules, agents, shadowed, vecByPath, embeddings: embBuf, embedDim, cacheHit: false };
}

export async function loadEcosystemWithCacheAsync(cwd, options = {}) {
  const home = options.homeDir || os.homedir();
  const { skillRoots, ruleRoots, agentRoots } = collectLocalRoots(cwd, { homeDir: home });
  const allRoots = [...skillRoots, ...ruleRoots, ...agentRoots];
  const embedDim = options.embedDim || 256;
  const embedder = options.embedder || null;

  if (!options.noCache && options.cacheDir) {
    const cache = await loadValidatedCacheAsync(options.cacheDir, allRoots, { embedDim });
    return buildEcosystemFromCacheResult(cache, allRoots, options, embedder, embedDim);
  }
  return loadEcosystemWithCache(cwd, options);
}

export function loadEcosystemWithCache(cwd, options = {}) {
  const home = options.homeDir || os.homedir();
  const { skillRoots, ruleRoots, agentRoots } = collectLocalRoots(cwd, { homeDir: home });
  const allRoots = [...skillRoots, ...ruleRoots, ...agentRoots];
  const embedDim = options.embedDim || 256;
  const embedder = options.embedder || null;

  if (!options.noCache && options.cacheDir) {
    const cache = loadValidatedCache(options.cacheDir, allRoots, { embedDim });
    return buildEcosystemFromCacheResult(cache, allRoots, options, embedder, embedDim);
  }

  const skillScan = scanSkills(skillRoots);
  const ruleScan = scanRules(ruleRoots);
  const agentScan = scanAgents(agentRoots);
  const vecByPath = new Map();
  if (embedder) {
    for (const e of [...skillScan.skills, ...ruleScan.rules, ...agentScan.agents]) {
      vecByPath.set(e.path, embedder(e));
    }
  }
  return {
    skills: skillScan.skills,
    rules: ruleScan.rules,
    agents: agentScan.agents,
    shadowed: [...skillScan.shadowed, ...ruleScan.shadowed, ...agentScan.shadowed],
    vecByPath,
    cacheHit: false,
  };
}

export function scanRules(roots) {
  const { items, shadowed } = scanMarkdownFiles(roots, "rule");
  return { rules: items, shadowed };
}

export function scanAgents(roots) {
  const { items, shadowed } = scanMarkdownFiles(roots, "agent");
  return { agents: items, shadowed };
}

const DOMAIN_ANCHOR_VOCAB = [
  "temporal",
  "kafka",
  "retries",
  "retry",
  "kubernetes",
  "docker",
  "redis",
  "graphql",
  "grpc",
  "stripe",
  "tailwind",
  "prisma",
  "drizzle",
  "oauth",
  "jwt",
  "webhook",
  "workflow",
  "checkout",
  "billing",
  "payment",
  "session",
  "cookie",
  "database",
  "migration",
  "latency",
  "security",
  "performance",
  "brainstorm",
  "diagnose",
  "verify",
  "verification",
  "refactor",
  "authentication",
  "authorization",
  "debugging",
  "cloudflare",
  "postgres",
  "fastapi",
  "nextjs",
  "typescript",
  "python",
  "rust",
  "golang",
  "flutter",
  "website",
  "webpage",
  "portfolio",
  "interactive",
  "dashboard",
  "analytics",
  "responsive",
  "rendering",
  "frontend",
  "motion",
  "animation",
  "animejs",
  "threejs",
  "webgl",
  "gsap",
  "unslop",
  "impeccable",
  "dimensional",
  "shadcn",
  "liquid-glass",
  "canvas-ui",
  "looseleaf",
  "tegaki",
  "hairline",
  "ascii",
  "ascii-rest",
  "css-doodle",
  "spectral",
  "glsl",
  "raymarching",
  "maptoposter",
  "pixelcore",
  "anatomy",
  "cloud-lab",
  "volumetric",
  "handwriting",
  "isometric",
  "glassmorphism",
  "anti-slop",
  "design",
  "ui",
  "cool",
  "smooth",
  "react",
  "neural",
  "network",
  "embedding",
  "embeddings",
  "vector",
  "router",
  "cache",
  "weights",
  "mlp",
  "adapter",
  "cursor",
  "windsurf",
  "opencode",
  "chatgpt",
  "codex",
  "claude",
  "anthropic",
  "openai",
  "gemini",
  "tokenizer",
  "quantize",
  "tokens",
  "slop",
  "vibecoded",
  "3d",
  "webgl",
  "webgl2",
  "webgpu",
  "scrolltrigger",
  "kubelka",
  "pigment",
  "cutaway",
  "exploded",
  "cartography",
  "openstreetmap",
  "poster",
  "doodle",
  "radix",
  "lucide",
  "svg",
  "shader",
  "shaders",
  "clouds",
  "sky",
  "sprite",
  "sprites",
  "tileset",
  "opentelemetry",
  "microservices",
  "outbox",
  "webhook",
  "webhooks",
  "viewtransition",
  "transitions",
  "compound",
  "composition",
  "guidelines",
  "hydration",
  "touch",
  "overscroll",
];

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "our", "have", "has",
  "are", "was", "were", "will", "would", "could", "should", "can", "cannot", "not", "able",
  "very", "just", "like", "maybe", "please", "pls", "plz", "help", "make", "thing", "stuff",
  "lol", "bro", "man", "hey", "hi", "tbh", "idk", "there", "here", "when", "then", "also",
  "add", "fix", "give", "use", "using", "need", "want", "try", "tried", "get", "got", "keeps",
  "keep", "acts", "acting", "something", "some", "any", "all", "about", "what", "how", "why",
  "ppl", "people", "properly", "explain", "clear", "command", "user", "users", "skills",
  "skill", "best", "good", "better", "weird", "click", "sign", "too", "they", "them",
  "look", "looks", "feel", "feels", "super", "really", "build", "create", "these", "those", "their",
]);

const CRAFT_QUALITY_RE =
  /\b(cool|awesome|stunning|amazing|premium|modern|sleek|beautiful|pretty|smooth|interactive|animated|animate|polish|polished|dope|fire|wow|flashy|aesthetic|super|best|sick|insane|pop|alive|killer|epic|fancy|3d|rock solid|unbreakable|enterprise|blazing|creative|creativity|peak|trendy|viral|cinematic|studio|editorial|crisp|bold|dynamic|electric|hype|grind|neat|classy|printable|magazine|gorgeous|eye-catching|presentable)\b/i;

const WEB_SURFACE_RE = /\b(website|site|web|webpage|landing|frontend|ui|dashboard|portfolio|homepage)\b/i;
const PROJECT_SURFACE_RE =
  /\b(cbse|ncert|icse|school\s+project|school\s+projects|project\s+file|practical\s+file|lab\s+manual|investigatory|art[\s-]integrated|science\s+exhibition|science\s+fair|chart[\s-]paper|exhibition\s+poster|school\s+poster|scrapbook|front[\s-]page|cover[\s-]page|viva|school\s+slides|school\s+ppt|project\s+ppt|project\s+slides|project\s+presentation|working\s+model|static\s+model|science\s+model|school\s+model|mind[\s-]?map|infographic\s+poster|acknowledgement|bibliography|placard|bulletin\s+board)\b/i;
const VIDEO_SURFACE_RE =
  /\b(video|videos|reel|reels|short|shorts|tiktok|instagram|edit|edits|editing|montage|clip|clips|footage|remotion|ffmpeg|invideo|kling|caption|captions|subtitle|subtitles|beat|beats|bpm|drop|drops|music|song|audio|ducking|transition|transitions|xfade|color\s*grade|colour\s*grade|grading|pacing|camera\s*motion|whip|punch|kinetic|motion\s*graphics|timeline|cut|cuts|lut|sfx)\b/i;
const BACKEND_SURFACE_RE = /\b(backend|api|server|service|endpoint|microservice)\b/i;
const ARCH_SURFACE_RE = /\b(code|codebase|architecture|repo|module)\b/i;
const MOBILE_EXPLICIT_RE = /\b(mobile|react-native|expo|ios|android|flutter|swift|kotlin)\b/i;
const THREED_SURFACE_RE = /\b(3d|webgl|three|threejs|r3f|spatial|immersive|shader)\b/i;
const VIZ_SURFACE_RE = /\b(chart|charts|graph|viz|visualization|analytics|dashboard|metrics)\b/i;
const GAME_SURFACE_RE = /\b(game|canvas|arcade|sprite|phaser|pixi)\b/i;

const SLANG_FIXES = {
  xplain: "explain",
  tbh: "idk",
  stuf: "stuff",
  ppl: "users",
  creds: "credentials",
  laggy: "slow",
  lag: "slow",
};

const COMMON_DEV_ENGLISH = new Set([
  "dark", "light", "mode", "toggle", "theme", "color", "colors", "style", "styles",
  "script", "scripts", "parsing", "parse", "parser", "throwing", "throw", "error", "errors",
  "exception", "exceptions", "traceback", "keyerror", "typeerror", "valueerror", "indexerror",
  "csv", "json", "yaml", "toml", "html", "css", "form", "forms", "input", "inputs", "field",
  "file", "files", "line", "lines", "unit", "units", "component", "components", "clean", "cleanly",
  "refactor", "refactoring", "build", "builds", "building", "minute", "minutes", "second", "seconds",
  "hour", "hours", "taking", "take", "long", "slow", "fast", "docker", "container", "containers",
  "summarize", "summary", "explain", "overview", "code", "codebase", "repo", "repository", "project",
  "app", "apps", "saas", "breaking", "break", "without", "deploy", "deploying", "prod", "production",
  "staging", "fix", "bug", "bugs", "crash", "crashing", "crashes", "random", "randomly", "login",
  "logout", "signin", "signup", "auth", "state", "props", "hook", "hooks", "table", "button",
  "modal", "menu", "nav", "navbar", "sidebar", "page", "pages", "route", "routes", "endpoint",
  "endpoints", "query", "queries", "schema", "migration", "create", "update", "delete", "read",
  "write", "list", "search", "filter", "sort", "render", "rendering", "loading", "spinner", "cache",
  "memory", "leak", "worker", "thread", "async", "await", "promise", "retry", "retries", "timeout",
  "hang", "freeze", "check", "verify", "test", "tests", "testing", "lint", "format", "setup",
  "config", "env", "port", "host", "server", "client", "browser", "window", "click", "scroll",
  "hover", "focus", "blur", "upload", "download", "stream", "socket", "websocket", "email",
  "webhook", "stripe", "billing", "checkout", "payment", "plan", "tier", "user", "users", "role",
  "roles", "admin", "owner", "team", "member", "profile", "settings", "dashboard", "chart",
  "graph", "report", "export", "import", "start", "stop", "open", "close", "save", "load", "run",
  "pass", "fail", "failing", "fails", "failed", "works", "work", "working", "issue", "issues",
  "rest", "graphql", "grpc", "across", "transactions", "transaction", "transitions", "coupling",
  "hotspots", "hotspot", "circular", "deps", "dependencies", "dependency", "monorepo", "multi-tenant",
  "microservices", "microservice", "event-driven", "outbox", "tracing", "telemetry", "canary",
  "rollout", "rollback", "ledger", "webhooks", "integration", "audit", "packages", "package",
  "modules", "module", "workflows", "orchestrate", "orchestration", "safely", "changes", "change",
  "modular", "legacy", "infra", "deployment", "subagent", "subagents", "parallel", "staged",
  "rbac", "zero-downtime", "eliminate", "split", "entire", "multiple", "gates", "gate",
  "cloud", "cluster", "clusters", "infrastructure", "gcp", "aws", "azure", "serverless",
  "terraform", "helm", "ingress", "vpc", "subnet", "bucket", "storage", "compute",
  "instance", "instances", "pod", "pods", "node", "nodes", "service", "services",
  "workers", "queue", "queues", "topic", "topics", "event", "events", "metric", "metrics",
  "alert", "alerts", "dashboards", "pipeline", "pipelines", "deployment", "deployments",
  "release", "releases", "animation", "animations", "animate", "shader", "shaders", "sprite",
  "sprites", "pixel", "pixels", "poster", "posters", "diagram", "diagrams", "canvas",
  "review", "guidelines", "compound", "boolean", "variant", "variants",
  "transition", "reorder", "shared",
  "glass", "paper", "sketch", "handwriting", "pigment", "gradient", "gradients", "palette",
  "video", "videos", "edit", "edits", "editing", "reel", "reels", "short", "shorts", "tiktok",
  "instagram", "studio", "grade", "grading", "colour", "color", "cinematic", "editorial",
  "trendy", "viral", "aesthetic", "creative", "creativity", "peak", "grind", "hype", "bold",
  "dynamic", "electric", "crisp", "kinetic", "transition", "transitions", "xfade", "cut", "cuts",
  "cutting", "beat", "beats", "bpm", "tempo", "rhythm", "sync", "synced", "pacing", "music",
  "song", "songs", "audio", "sound", "sfx", "whoosh", "ducking", "drop", "drops", "flash",
  "flashes", "punch", "zoom", "whip", "shake", "montage", "footage", "clip", "clips", "caption",
  "captions", "subtitle", "subtitles", "overlay", "overlays", "serif", "hook", "loop", "seamless",
  "remotion", "ffmpeg", "invideo", "kling", "timeline", "keyframe", "keyframes", "lut", "lufs",
  "hdr", "sdr", "photo", "photos", "picture", "pictures", "text", "voice", "voiceover", "adapt",
  "adapts", "demand", "demands", "think", "hard", "always", "show", "very", "feel",
  "cbse", "ncert", "icse", "school", "schools", "class", "classes", "student", "students",
  "homework", "assignment", "assignments", "investigatory", "practical", "practicals",
  "manual", "acknowledgement", "certificate", "bibliography", "webliography", "index",
  "viva", "exhibition", "fair", "scrapbook", "placard", "placards", "brochure", "flyer",
  "slide", "slides", "deck", "decks", "presentation", "presentations", "ppt", "pptx",
  "pdf", "docx", "mindmap", "infographic", "infographics", "blueprint", "blueprints",
  "charts", "diagrams", "tables", "formulas", "equations", "questions", "answers",
  "worksheet", "rubric", "neat", "classy", "handwritten", "printable", "cover", "front",
  "margin", "margins", "subject", "subjects", "physics", "chemistry", "biology", "history",
  "geography", "economics", "maths", "mathematics", "science", "english", "hindi",
  "computer", "syllabus", "chapter", "topic", "making", "model", "models", "working",
  "static", "bulletin", "board", "notebook", "workbook", "portfolio", "magazine",
  "tri-fold", "trifold", "arduino", "esp32", "eco-friendly", "thermocol", "sunboard",
  "cardboard", "gorgeous", "presentable", "eye-catching",
]);

const COLLOQUIAL_RULES = [
  {
    pattern: /\b(idk|not sure|cant explain|cannot explain|not able|unclear|vague|something wrong|make it better|do the best|doesnt work|doesn't work)\b/i,
    fog: true,
    terms: ["ambiguous", "brainstorm"],
  },
  {
    pattern: /\b(random|randomly|sometimes|weird|acts weird|acting weird|intermittent|crash|crashes|crashing|error|errors|exception|traceback|keyerror|typeerror|bug|bugs|broken|fail|fails|failing|keeps breaking|keeps crashing|connection drops|requests dropping|packets dropping|outage|incident|flaky)\b/i,
    fog: false,
    terms: ["flaky", "debug", "diagnose", "bug"],
  },
  {
    pattern: /\b(laggy|lag|takes forever|taking \d+ minutes|sluggish|slow|hangs|freezes|spinner|timeout)\b/i,
    fog: false,
    terms: ["slow", "performance", "optimize"],
  },
  {
    pattern: /\b(sign in|signin|log in|login|logged out|locked out|401|403|creds|password|session|cookie|auth|safe|secure|hack)\b/i,
    fog: false,
    terms: ["auth", "security", "session"],
  },
  {
    pattern: /\b(db|sql|query|queries|postgres|database|migration|schema)\b/i,
    fog: false,
    terms: ["database", "postgres", "sql"],
  },
  {
    pattern: /\b(checkout|billing|payment|charge|stripe|order)\b/i,
    fog: false,
    terms: ["payment", "security", "auth"],
  },
];

function damerauLevenshtein(a, b, maxDist = 2) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[m][n];
}

let CACHED_BASE_VOCAB = null;
const VOCAB_BY_ENTRIES = new WeakMap();

function getBaseVocab() {
  if (CACHED_BASE_VOCAB) return CACHED_BASE_VOCAB;
  const vocab = new Set(DOMAIN_ANCHOR_VOCAB);
  for (const [k, vals] of Object.entries(CONCEPT_MAP)) {
    vocab.add(k);
    for (const v of vals) vocab.add(v);
  }
  for (const d of STACK_DETECTORS) {
    vocab.add(d.tag);
    for (const ex of d.excludes || []) vocab.add(ex);
  }
  for (const sw of STOPWORDS) {
    if (sw.length >= 4) vocab.add(sw);
  }
  CACHED_BASE_VOCAB = vocab;
  return vocab;
}

export function buildVocabulary(entries = []) {
  const baseVocab = getBaseVocab();
  if (!entries || entries.length === 0) return new Set(baseVocab);

  const cached = VOCAB_BY_ENTRIES.get(entries);
  if (cached && cached.length === entries.length) {
    return cached.vocab;
  }

  const vocab = new Set(baseVocab);
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    const nameToks = e.nameTokens || (e.name ? e.name.toLowerCase().split(/[-_]+/) : []);
    for (let j = 0; j < nameToks.length; j += 1) {
      if (nameToks[j].length >= 3) vocab.add(nameToks[j]);
    }
    if (e.vocabTokens) {
      for (let j = 0; j < e.vocabTokens.length; j += 1) vocab.add(e.vocabTokens[j]);
    }
  }
  VOCAB_BY_ENTRIES.set(entries, { length: entries.length, vocab });
  return vocab;
}

function consonantSkeleton(word) {
  return word.replace(/[aeiou]/g, "");
}

function skeletonOverlap(a, b) {
  const sa = consonantSkeleton(a);
  const sb = consonantSkeleton(b);
  if (!sa || !sb) return 0;
  let matches = 0;
  const setB = new Set(sb.split(""));
  for (const ch of sa) {
    if (setB.has(ch)) matches += 1;
  }
  return matches / Math.max(sa.length, sb.length);
}

export function correctTokenTypos(tokens, vocab) {
  let vocabList = null;
  const corrected = [];
  const corrections = [];

  for (const raw of tokens) {
    let clean = raw.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!clean) continue;
    if (SLANG_FIXES[clean]) {
      const mapped = SLANG_FIXES[clean];
      if (mapped !== clean) corrections.push({ raw: clean, corrected: mapped, distance: 1 });
      clean = mapped;
    }
    if (vocab.has(clean) || COMMON_DEV_ENGLISH.has(clean) || clean.length < 4 || /^\d+$/.test(clean) || /^[a-z-]+\d+(?:\.\d+)?$/i.test(clean)) {
      corrected.push(clean);
      continue;
    }

    if (!vocabList) vocabList = Array.from(vocab).filter((w) => w.length >= 4);
    const maxDist = clean.length >= 6 ? 2 : 1;
    let bestWord = null;
    let bestDist = maxDist + 1;

    for (const cand of vocabList) {
      if (Math.abs(cand.length - clean.length) > maxDist) continue;
      if (maxDist === 1 && clean.length <= 5 && cand[0] !== clean[0]) continue;
      if (maxDist === 2 && clean.length === 6 && cand[0] !== clean[0]) continue;
      const d = damerauLevenshtein(clean, cand, maxDist);
      if (d === 2 && (cand[0] !== clean[0] || skeletonOverlap(clean, cand) < 0.72)) continue;
      if (
        d < bestDist ||
        (d === bestDist &&
          bestWord &&
          ((cand[0] === clean[0] && bestWord[0] !== clean[0]) ||
            (cand[0] === bestWord[0] && cand[1] === clean[1] && bestWord[1] !== clean[1])))
      ) {
        bestDist = d;
        bestWord = cand;
      }
    }

    if (bestWord && bestDist <= maxDist) {
      corrected.push(bestWord);
      corrections.push({ raw: clean, corrected: bestWord, distance: bestDist });
    } else {
      corrected.push(clean);
    }
  }

  return { corrected, corrections };
}

const SHORT_TECH_ALLOWLIST = new Set(["ui", "ux", "3d", "2d", "db", "ci", "cd", "js", "ts", "go"]);

export function decodeHumanDemand(rawText, vocab, workspaceTags = []) {
  const normalized = (rawText || "")
    .toLowerCase()
    .replace(/\bthree\.js\b/g, "threejs")
    .replace(/\bspectral\.js\b/g, "spectral-js")
    .replace(/\bascii\.rest\b/g, "ascii-rest")
    .replace(/\bnext\.js\b/g, "nextjs")
    .replace(/\b(isnt|isn't)\b/g, "is not")
    .replace(/\b(cant|can't)\b/g, "cannot")
    .replace(/\b(doesnt|doesn't)\b/g, "does not")
    .replace(/\b(wont|won't)\b/g, "will not")
    .replace(/\b(dont|don't)\b/g, "do not")
    .replace(/[^a-z0-9\s/_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let fogDetected = false;
  const processTerms = new Set();
  const symptomFacets = [];
  const riskTerms = new Set();

  for (const rule of COLLOQUIAL_RULES) {
    if (rule.pattern.test(normalized)) {
      if (rule.fog) fogDetected = true;
      for (const t of rule.terms) {
        if (t === "ambiguous" || t === "brainstorm") processTerms.add(t);
        else if (t === "security" || t === "auth" || t === "payment") riskTerms.add(t);
      }
      symptomFacets.push(rule.terms.join(" "));
    }
  }

  const rawTokens = normalized
    .split(/[\s,/]+/)
    .filter((t) => (t.length >= 3 || SHORT_TECH_ALLOWLIST.has(t)) && !STOPWORDS.has(t));
  const { corrected, corrections } = correctTokenTypos(rawTokens, vocab);
  const uniqueContent = Array.from(new Set(corrected)).filter(
    (t) => (t.length >= 3 || SHORT_TECH_ALLOWLIST.has(t)) && !STOPWORDS.has(t)
  );

  const domainTokens = uniqueContent.filter(
    (t) => !["ambiguous", "brainstorm", "flaky", "debug", "diagnose", "slow", "performance"].includes(t)
  );

  const hasCraftAmbition = CRAFT_QUALITY_RE.test(normalized);
  const hasWebSurface = WEB_SURFACE_RE.test(normalized) && !MOBILE_EXPLICIT_RE.test(normalized);
  const hasProjectSurface = PROJECT_SURFACE_RE.test(normalized);
  const hasVideoSurface = VIDEO_SURFACE_RE.test(normalized);
  const hasBackendSurface = BACKEND_SURFACE_RE.test(normalized);
  const hasArchSurface = ARCH_SURFACE_RE.test(normalized);
  const hasCraftSurface = hasWebSurface || hasProjectSurface || hasVideoSurface || hasBackendSurface || hasArchSurface;
  const hasBugSignal = symptomFacets.some(
    (sf) => sf.includes("debug") || sf.includes("bug") || sf.includes("slow")
  );
  const hasRiskSignal = riskTerms.has("auth") || riskTerms.has("security") || riskTerms.has("payment");
  const hasBugOrFog = fogDetected || hasBugSignal;
  const hasMixedCraftAndBug = hasCraftAmbition && hasCraftSurface && (hasBugOrFog || hasRiskSignal);

  let intentMode = "DIRECT_EXECUTE";
  let clarity = "CLEAR";

  if ((hasCraftAmbition && hasCraftSurface && !hasBugOrFog && !hasRiskSignal) || (hasProjectSurface && !hasBugOrFog && !hasRiskSignal)) {
    intentMode = "PROACTIVE_CRAFT_ELEVATION";
    clarity = "CREATIVE_OPEN";
  } else if (hasMixedCraftAndBug) {
    clarity = fogDetected ? "HIGH_FOG" : "PARTIAL";
    intentMode = "CLARIFY_FIRST";
  } else {
    if (domainTokens.length <= 2 && !hasBugSignal) fogDetected = true;
    clarity = fogDetected ? "HIGH_FOG" : domainTokens.length <= 3 ? "PARTIAL" : "CLEAR";
    intentMode = clarity === "CLEAR" ? "DIRECT_EXECUTE" : "CLARIFY_FIRST";
  }

  const facets = [];
  const seenFacetSignatures = new Set();
  const addFacet = (facetStr) => {
    const sig = facetStr.split(/\s+/).filter(Boolean).sort().join(" ");
    if (!sig || seenFacetSignatures.has(sig)) return;
    seenFacetSignatures.add(sig);
    facets.push(facetStr);
  };

  if (intentMode === "PROACTIVE_CRAFT_ELEVATION" || hasMixedCraftAndBug) {
    if (hasMixedCraftAndBug) {
      if (fogDetected || processTerms.size > 0) {
        addFacet(Array.from(new Set(["brainstorm", "ambiguous", ...processTerms])).join(" "));
      }
      for (const sf of symptomFacets) {
        addFacet(sf);
      }
      if (riskTerms.size > 0) {
        addFacet(Array.from(riskTerms).join(" "));
      }
    }
    if (hasWebSurface) {
      addFacet("frontend design direction aesthetic");
      addFacet("motion animation spring react");
      addFacet("interface polish accessibility typography");
      if (THREED_SURFACE_RE.test(normalized)) {
        addFacet("threejs 3d");
      }
      if (VIZ_SURFACE_RE.test(normalized)) {
        addFacet("echarts visualization");
      }
      if (GAME_SURFACE_RE.test(normalized)) {
        addFacet("phaser game");
      }
      if (!hasMixedCraftAndBug) {
        addFacet("animejs animation");
      }
      const coveredCraftTerms = new Set(facets.join(" ").split(/\s+/));
      const explicitExtra = domainTokens.filter(
        (t) => !coveredCraftTerms.has(t) && !/^(website|webpage|landing|frontend|backend|app|project|site|remove|generic|make|look)$/.test(t)
      );
      if (explicitExtra.length > 0) {
        addFacet(explicitExtra.slice(0, 4).join(" "));
      }
    }
    if (hasProjectSurface) {
      if (/\b(slide|slides|ppt|pptx|deck|presentation)\b/i.test(normalized)) {
        addFacet("school-project-slides presentation slides ppt viva");
      }
      if (/\b(poster|chart|mind[\s-]?map|infographic|bulletin|tri-?fold|exhibition\s+poster)\b/i.test(normalized)) {
        addFacet("poster-chart-maker chart paper exhibition poster mindmap");
      }
      if (/\b(working\s+model|static\s+model|science\s+model|school\s+model|placard|arduino|esp32|exhibition|science\s+fair|viva)\b/i.test(normalized)) {
        addFacet("project-model-blueprint working model placard viva");
      }
      addFacet("cbse-project-file cbse school project aesthetic printable");
      if (/\b(hand[\s-]?drawn|sketch|notebook|scrapbook|paper|doodle)\b/i.test(normalized)) {
        addFacet("looseleaf hand-drawn paper notebook");
      }
    }
    if (hasVideoSurface) {
      addFacet("video edit reel pacing transitions");
      addFacet("beat sync music bed audio ducking");
      addFacet("camera motion motion graphics colour grade");
      addFacet("remotion ffmpeg render captions");
      const coveredVideoTerms = new Set(facets.join(" ").split(/\s+/));
      const explicitVideoExtra = domainTokens.filter(
        (t) => !coveredVideoTerms.has(t) && !/^(make|want|need|always|very|show|think|hard|like|give|help|studio|creative|creativity|peak|grind|adapt|demands|edits)$/.test(t)
      );
      if (explicitVideoExtra.length > 0 && !hasWebSurface) {
        addFacet(explicitVideoExtra.slice(0, 4).join(" "));
      }
    }
    if (hasBackendSurface) {
      addFacet("api design backend architecture");
      addFacet("security review production audit");
      addFacet("tdd testing");
      if (!hasMixedCraftAndBug) {
        addFacet("opentelemetry observability");
      }
    }
    if (hasArchSurface && !hasWebSurface && !hasBackendSurface) {
      addFacet("codebase design architecture");
      addFacet("refactor simplifier dead code");
      addFacet("code review testing");
    }
  } else {
    if (clarity === "HIGH_FOG" || processTerms.size > 0) {
      addFacet(Array.from(new Set(["brainstorm", "ambiguous", ...processTerms])).join(" "));
    }
    for (const sf of symptomFacets) {
      addFacet(sf);
    }

    if (domainTokens.length > 0) {
      for (let i = 0; i < domainTokens.length; i += 3) {
        addFacet(domainTokens.slice(i, i + 3).join(" "));
      }
    } else if (workspaceTags.length > 0) {
      addFacet(workspaceTags.slice(0, 3).join(" "));
    }

    if (riskTerms.size > 0) {
      addFacet(Array.from(riskTerms).join(" "));
    } else if (facets.length === 0) {
      addFacet("verification complete check");
    }
  }

  const clarifyingPrompts = [];
  if (intentMode === "CLARIFY_FIRST") {
    const stackNote = workspaceTags.length > 0 ? ` in your ${workspaceTags.join("/")} workspace` : "";
    clarifyingPrompts.push(
      `What exact outcome or failing flow${stackNote} are you seeing (e.g., error message, slow endpoint, or missing feature)?`
    );
    if (riskTerms.has("auth") || riskTerms.has("security")) {
      clarifyingPrompts.push(
        "Should we prioritize diagnosing the current bug first before adding any new features or workflows?"
      );
    }
  }

  return {
    raw: rawText,
    normalized,
    intentMode,
    clarity,
    requiresVerificationGate: true,
    domainTokens,
    typoCorrections: corrections,
    interpretedTokens: uniqueContent,
    facets: Array.from(new Set(facets)),
    clarifyingPrompts,
  };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stemTerm(term) {
  if (term.length <= 4) return term;
  return term
    .replace(
      /(ations?|ization|ifying|ication|iness|ingly|edly|ments?|ness|ings?|ied|ies|ify|ing|ers?|ed|es|ly|s|e|y)$/i,
      ""
    )
    .slice(0, Math.max(4, term.length));
}

export function expandConcepts(rawTerms, vocab = null) {
  const primary = new Set();
  const expanded = new Set();

  for (const raw of rawTerms) {
    const clean = raw.trim().toLowerCase();
    if (!clean) continue;
    const rawParts = clean.split(/[\s,/]+/).filter((p) => p.length >= 2);
    const parts = vocab ? correctTokenTypos(rawParts, vocab).corrected : rawParts;
    for (const part of parts) {
      if (part.length < 2) continue;
      primary.add(part);
      const synonyms = CONCEPT_MAP[part];
      if (synonyms) {
        for (const syn of synonyms) expanded.add(syn);
      }
    }
  }

  for (const p of primary) {
    expanded.delete(p);
  }

  return {
    primary: Array.from(primary),
    expanded: Array.from(expanded),
  };
}

function compileTerm(term, weight) {
  const stem = stemTerm(term);
  return {
    term,
    stem,
    weight,
    wordRe: new RegExp(`(^|[^a-z0-9])${escapeRegex(term)}([^a-z0-9]|$)`),
    stemRe:
      stem.length >= 4
        ? new RegExp(`(^|[^a-z0-9])${escapeRegex(stem)}[a-z0-9]*`)
        : null,
  };
}

export function compileQuerySpec(querySpec, workspaceTags = []) {
  const primary = Array.isArray(querySpec) ? querySpec : querySpec.primary || [];
  const expanded = Array.isArray(querySpec) ? [] : querySpec.expanded || [];
  return {
    primaryCompiled: primary.map((t) => compileTerm(t, 1.0)),
    expandedCompiled: expanded.map((t) => compileTerm(t, 0.55)),
    tagRes: workspaceTags.map(
      (tag) => new RegExp(`(^|[^a-z0-9])${escapeRegex(tag)}([^a-z0-9]|$)`, "i")
    ),
  };
}

function scoreCompiledTerm(ct, entry) {
  const nameLower = entry.nameLower ?? entry.name.toLowerCase();
  const nameTokens = entry.nameTokens ?? nameLower.split(/[-_]+/);
  const descLower = entry.descLower ?? (entry.description || "").toLowerCase();
  const headingsLower = entry.headingsLower ?? (entry.headings || []).join(" ").toLowerCase();

  let termScore = 0;

  if (nameLower === ct.term) {
    termScore += 14;
  } else if (nameTokens.includes(ct.term)) {
    termScore += 9;
  } else if (ct.stemRe && nameLower.includes(ct.stem) && ct.stemRe.test(nameLower)) {
    termScore += 8;
  } else if (ct.term.length >= 5 && nameLower.includes(ct.term)) {
    termScore += 5.5;
  }

  if (descLower.includes(ct.term) && ct.wordRe.test(descLower)) {
    termScore += 5;
  } else if (ct.stemRe && descLower.includes(ct.stem) && ct.stemRe.test(descLower)) {
    termScore += 3.5;
  } else if (ct.term.length >= 5 && descLower.includes(ct.term)) {
    termScore += 2.5;
  }

  if (
    headingsLower &&
    ((headingsLower.includes(ct.term) && ct.wordRe.test(headingsLower)) ||
      (ct.stemRe && headingsLower.includes(ct.stem) && ct.stemRe.test(headingsLower)))
  ) {
    termScore += 2.5;
  }

  return termScore * ct.weight;
}

export function scoreEntryNumeric(entry, compiled) {
  const sourceLower = entry.sourceLower ?? (entry.source || "").toLowerCase();
  let score = 0;
  let matchedPrimary = 0;
  let sourceBonus = 0;

  const prim = compiled.primaryCompiled;
  for (let i = 0; i < prim.length; i += 1) {
    const ct = prim[i];
    const s = scoreCompiledTerm(ct, entry);
    if (s > 0) {
      matchedPrimary += 1;
      score += s;
    } else if (sourceLower.includes(ct.term)) {
      sourceBonus += 1;
    }
  }

  const exp = compiled.expandedCompiled;
  for (let i = 0; i < exp.length; i += 1) {
    const s = scoreCompiledTerm(exp[i], entry);
    if (s > 0) score += s;
  }

  if (matchedPrimary > 1) score += (matchedPrimary - 1) * 4;
  score += sourceBonus > 1.5 ? 1.5 : sourceBonus;
  if (score <= 0) return 0;

  if (compiled.tagRes.length > 0) {
    const nameDesc = `${entry.nameLower ?? entry.name} ${entry.descLower ?? entry.description} ${sourceLower}`;
    for (let i = 0; i < compiled.tagRes.length; i += 1) {
      if (compiled.tagRes[i].test(nameDesc)) {
        score += 3.5;
        break;
      }
    }
  }

  const tierBoost =
    entry.tier === "workspace" ? 0.4 : entry.tier === "global" ? 0.3 : entry.tier === "plugin" ? 0.2 : 0.1;
  const kindBoost = entry.kind === "skill" ? 0.2 : entry.kind === "agent" ? 0.1 : 0.05;
  return Math.round((score + tierBoost + kindBoost) * 10) / 10;
}

export function scoreEntry(entry, querySpec, workspaceTagsOrCompiled = []) {
  const compiled = querySpec.primaryCompiled
    ? querySpec
    : compileQuerySpec(
        querySpec,
        Array.isArray(workspaceTagsOrCompiled) ? workspaceTagsOrCompiled : []
      );
  const sourceLower = entry.sourceLower ?? (entry.source || "").toLowerCase();

  let score = 0;
  let matchedPrimary = 0;
  let matchedConcept = 0;
  let sourceBonus = 0;

  for (const ct of compiled.primaryCompiled) {
    const s = scoreCompiledTerm(ct, entry);
    if (s > 0) {
      matchedPrimary += 1;
      score += s;
    } else if (sourceLower.includes(ct.term)) {
      sourceBonus += 1;
    }
  }

  for (const ct of compiled.expandedCompiled) {
    const s = scoreCompiledTerm(ct, entry);
    if (s > 0) {
      matchedConcept += 1;
      score += s;
    }
  }

  if (matchedPrimary > 1) {
    score += (matchedPrimary - 1) * 4;
  }
  score += Math.min(sourceBonus, 1.5);

  if (score > 0 && compiled.tagRes.length > 0) {
    const nameDesc = `${entry.nameLower ?? entry.name} ${entry.descLower ?? entry.description} ${sourceLower}`;
    for (const tagRe of compiled.tagRes) {
      if (tagRe.test(nameDesc)) {
        score += 3.5;
        break;
      }
    }
  }

  if (score > 0) {
    const tierBoost =
      entry.tier === "workspace"
        ? 0.4
        : entry.tier === "global"
          ? 0.3
          : entry.tier === "plugin"
            ? 0.2
            : 0.1;
    const kindBoost = entry.kind === "skill" ? 0.2 : entry.kind === "agent" ? 0.1 : 0.05;
    score += tierBoost + kindBoost;
  }

  return {
    score: Math.round(score * 10) / 10,
    matchedPrimary,
    matchedConcept,
  };
}

function compileExcludes(excludeTerms) {
  return (excludeTerms || []).map((ex) => ({
    ex,
    re:
      ex.length <= 4
        ? new RegExp(`(^|[^a-z0-9])${escapeRegex(ex)}([^a-z0-9]|$)`, "i")
        : null,
  }));
}

function isExcluded(entry, compiledExcludes) {
  if (!compiledExcludes || compiledExcludes.length === 0) return false;
  const hay = `${entry.nameLower ?? entry.name.toLowerCase()} ${entry.descLower ?? entry.description.toLowerCase()} ${entry.sourceLower ?? entry.source.toLowerCase()}`;
  return compiledExcludes.some((c) => (c.re ? c.re.test(hay) : hay.includes(c.ex)));
}

function rankEntries(entries, querySpec, opts, excludedNamesSet = null) {
  const workspaceTags = opts.workspaceTags || [];
  const compiledQuery = compileQuerySpec(querySpec, workspaceTags);
  const compiledExcludes = compileExcludes(opts.exclude);
  const winners = [];

  for (const entry of entries) {
    if (isExcluded(entry, compiledExcludes)) continue;
    if (excludedNamesSet && excludedNamesSet.has(`${entry.kind}:${entry.nameLower ?? entry.name.toLowerCase()}`)) {
      continue;
    }
    const { score, matchedPrimary, matchedConcept } = scoreEntry(entry, compiledQuery);
    if (score > 0) {
      winners.push({ ...entry, score, matchedPrimary, matchedConcept });
    }
  }

  winners.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return winners.slice(0, opts.limit).map((w) => serializeEntry(hydrateEntryDetails(w)));
}

export function inspectEntries(entries, names) {
  const wanted = names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  const byName = new Map();
  for (const entry of entries) {
    const key = entry.name.toLowerCase();
    if (!byName.has(key) || entry.kind === "skill") {
      byName.set(key, entry);
    }
  }

  const inspections = [];
  for (const w of wanted) {
    const entry = byName.get(w);
    if (!entry) continue;
    hydrateEntryDetails(entry);
    let bodySummary = "";
    try {
      const content = fs.readFileSync(entry.path, "utf8");
      const { body } = parseFrontmatterAndBody(content);
      bodySummary = firstParagraphPreview(body);
    } catch {
      bodySummary = entry.description;
    }
    inspections.push({
      kind: entry.kind,
      name: entry.name,
      source: entry.source,
      tier: entry.tier,
      path: entry.path,
      userOnly: entry.userOnly,
      description: entry.description,
      assets: entry.assets || [],
      headings: entry.headings,
      crossRefs: entry.crossRefs || [],
      overrides: entry.overrides,
      summary: bodySummary,
    });
  }
  return inspections;
}

function formatEntryLine(item) {
  const flags = [];
  if (item.kind !== "skill") flags.push(item.kind);
  if (item.userOnly) flags.push("user-only");
  if (item.assets && item.assets.length > 0) flags.push(`assets:${item.assets.join(",")}`);
  if (item.overrides && item.overrides.length > 0) {
    flags.push(`overrides:${item.overrides.map((o) => o.source).join(",")}`);
  }
  const flagStr = flags.length > 0 ? ` [${flags.join(" | ")}]` : "";
  const scoreStr = item.score > 0 ? ` (${item.score})` : "";
  const lines = [
    `- **${item.name}**${scoreStr} \`${item.source}\`${flagStr}`,
    `  Path: ${item.path}`,
  ];
  if (item.description) {
    lines.push(`  Desc: ${item.description}`);
  }
  return lines.join("\n");
}

export function runDiscovery(argv, envOpts = {}) {
  const opts = parseArgs(argv);
  const { skillRoots, ruleRoots, agentRoots } = collectLocalRoots(opts.cwd, envOpts);

  const skillScan = scanSkills(skillRoots);
  const ruleScan = opts.includeRules ? scanRules(ruleRoots) : { rules: [], shadowed: [] };
  const agentScan = opts.includeAgents ? scanAgents(agentRoots) : { agents: [], shadowed: [] };

  const allEntries = [...skillScan.skills, ...ruleScan.rules, ...agentScan.agents];
  const shadowedCount =
    skillScan.shadowed.length + ruleScan.shadowed.length + agentScan.shadowed.length;

  const workspaceSignals = opts.detect ? detectWorkspaceSignals(opts.cwd) : null;
  const workspaceTags = workspaceSignals ? workspaceSignals.detectedTags : [];
  const vocab = buildVocabulary(allEntries);

  let demandAnalysis = null;
  if (opts.demand) {
    demandAnalysis = decodeHumanDemand(opts.demand, vocab, workspaceTags);
    opts.facets = true;
    opts.terms = demandAnalysis.facets;
  }

  if (opts.inspect.length > 0) {
    const inspections = inspectEntries(allEntries, opts.inspect);
    return {
      mode: "inspect",
      totalUniqueSkills: skillScan.skills.length,
      totalIndexedEntries: allEntries.length,
      shadowedCount,
      workspaceSignals,
      inspections,
    };
  }

  if (opts.facets && opts.terms.length > 0) {
    const seenAcrossFacets = opts.dedupe ? new Set() : null;
    const facetGroups = opts.terms.map((rawFacet) => {
      const querySpec = expandConcepts([rawFacet], vocab);
      const hits = rankEntries(
        allEntries,
        querySpec,
        { limit: opts.perFacet, exclude: opts.exclude, workspaceTags },
        seenAcrossFacets
      );
      if (seenAcrossFacets) {
        for (const h of hits) {
          seenAcrossFacets.add(`${h.kind}:${h.name.toLowerCase()}`);
        }
      }
      return { facet: rawFacet, querySpec, results: hits };
    });

    return {
      mode: "facets",
      totalUniqueSkills: skillScan.skills.length,
      totalIndexedEntries: allEntries.length,
      shadowedCount,
      workspaceSignals,
      demandAnalysis,
      facets: facetGroups,
    };
  }

  const querySpec = expandConcepts(opts.terms, vocab);
  let results;
  if (opts.all || querySpec.primary.length === 0) {
    const compiledExcludes = compileExcludes(opts.exclude);
    results = allEntries
      .filter((e) => !isExcluded(e, compiledExcludes))
      .map((e) => serializeEntry({ ...e, score: 0, matchedPrimary: 0, matchedConcept: 0 }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!opts.all) {
      results = results.slice(0, opts.limit);
    }
  } else {
    results = rankEntries(allEntries, querySpec, {
      limit: opts.limit,
      exclude: opts.exclude,
      workspaceTags,
    });
  }

  return {
    mode: "query",
    totalUniqueSkills: skillScan.skills.length,
    totalIndexedEntries: allEntries.length,
    shadowedCount,
    workspaceSignals,
    querySpec,
    results,
  };
}

function formatTextReport(report) {
  const lines = [
    `Indexed ${report.totalUniqueSkills} unique skills (${report.totalIndexedEntries} total entries; ${report.shadowedCount} shadowed duplicates).`,
  ];

  if (report.workspaceSignals) {
    const ws = report.workspaceSignals;
    lines.push(
      `Workspace tags: ${ws.detectedTags.length > 0 ? ws.detectedTags.join(", ") : "none"} | Suggested excludes: ${ws.suggestedExcludes.length > 0 ? ws.suggestedExcludes.join(",") : "none"}`
    );
  }

  if (report.mode === "inspect") {
    for (const item of report.inspections) {
      lines.push(`\n### Inspect: ${item.name} (${item.kind} | ${item.source})`);
      lines.push(`Path: ${item.path}`);
      if (item.userOnly) lines.push("Invocation: user-only (inform user to invoke)");
      if (item.assets.length > 0) lines.push(`Assets: ${item.assets.join(", ")}`);
      if (item.headings.length > 0) lines.push(`Headings: ${item.headings.join(" | ")}`);
      if (item.crossRefs.length > 0) lines.push(`Cross-refs: ${item.crossRefs.join(", ")}`);
      if (item.description) lines.push(`Desc: ${item.description}`);
    }
    return lines.join("\n");
  }

  if (report.mode === "facets") {
    for (const group of report.facets) {
      lines.push(`\n### Facet: ${group.facet}`);
      if (group.querySpec.expanded.length > 0) {
        lines.push(`Expanded concepts: ${group.querySpec.expanded.join(", ")}`);
      }
      if (group.results.length === 0) {
        lines.push("No matching capabilities found.");
      } else {
        for (const item of group.results) {
          lines.push(formatEntryLine(item));
        }
      }
    }
    return lines.join("\n");
  }

  if (report.querySpec && report.querySpec.primary.length > 0) {
    lines.push(`Query terms: ${report.querySpec.primary.join(", ")}`);
    if (report.querySpec.expanded.length > 0) {
      lines.push(`Expanded concepts: ${report.querySpec.expanded.join(", ")}`);
    }
  }
  lines.push("");

  if (report.results.length === 0) {
    lines.push("No matching capabilities found. Broaden synonyms or run with --all.");
  } else {
    for (const item of report.results) {
      lines.push(formatEntryLine(item));
    }
  }
  return lines.join("\n");
}

function main() {
  const report = runDiscovery(process.argv.slice(2));
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(formatTextReport(report));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main();
}
