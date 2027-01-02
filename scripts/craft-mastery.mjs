#!/usr/bin/env node
/**
 * Anti-Slop Craft & Full-Stack Mastery Contracts + Honest 6-Pillar Craft Catalog:
 * - Positive UI/Backend engineering recipes for substantial UI/API asks
 * - Skips trivial single-token edits (typos, label renames)
 * - Honestly tags catalog items with installedLocally true/false (never overclaims)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CRAFT_CATALOG_PATH = path.resolve(SCRIPT_DIR, "..", "data", "craft-catalog.json");

const TRIVIAL_EDIT_RE = /\b(?:fix\s+(?:the\s+)?typo|rename\s+\w+\s+to\b|bump\s+\w+|what\s+does\s+this)\b/i;

const USER_SURFACE_RE =
  /\b(?:ui|ux|frontend|website|site|webpage|landing|dashboard|portfolio|page|component|modal|form|navbar|sidebar|slide|slides|ppt|poster|app|saas|react|nextjs|vue|css|tailwind)\b/i;

const BACKEND_SURFACE_RE =
  /\b(?:api|backend|server|endpoint|route|express|fastify|hono|database|postgres|postgresql|prisma|drizzle|sql|webhook|stripe|auth|oauth|jwt|rbac|worker|queue|graphql|rest|fetch|ssrf|xss|csrf|idor|upload)\b/i;

const SECURITY_TRIGGER_RE =
  /(?:\b(?:auth|login|session|cookie|jwt|oauth|rbac|secret|key|token|stripe|payment|billing|webhook|cors|sql|sqli|ssrf|xss|csrf|idor|rce|injection|sanitize|svg|upload|fetch|url|redirect|admin|tenant|api|express|fastify|hono)\b|(?:^|[^a-z0-9.])\.env(?:\.[a-z0-9_-]+)?\b|[a-z0-9]_(?:key|secret|token|password|url|credential|pass)(?:_[a-z0-9]+)?\b)/i;

const BLEND_TASTE_CANDIDATES = [
  "unslop",
  "impeccable",
  "make-interfaces-feel-better",
  "web-design-guidelines",
  "frontend-design-direction",
  "looseleaf",
  "liquid-glass",
  "canvas-ui",
  "spectral-js",
  "threejs",
  "gsap",
];

let cachedCatalog = null;
function loadCraftCatalog() {
  if (cachedCatalog) return cachedCatalog;
  try {
    cachedCatalog = JSON.parse(fs.readFileSync(CRAFT_CATALOG_PATH, "utf8"));
  } catch {
    cachedCatalog = { pillars: [], items: [] };
  }
  return cachedCatalog;
}

const CREATIVE_DIRECTIONS = [
  {
    id: "liquid-glass",
    re: /\b(?:liquid|glass|apple|macos|blur|lens|spatial)\b/,
    name: "Refracting Tactile Glass",
    paletteTokens: { surface: "#f5f7fa", ink: "#0f172a", accent: "#0071e3", muted: "rgba(15,23,42,0.08)" },
    typographyPairing: "SF Pro / Plus Jakarta Sans display + Inter body + JetBrains Mono numerals",
    motionCurve: "cubic-bezier(0.22, 1, 0.36, 1) (260ms optical snap, spring stiffness 280 / damping 26)",
    pillarBlend: ["Taste", "UI", "Motion"],
    remixIdeas: [
      "Translucent layered nav lens with subtle backdrop-filter blur and 1px inner specular highlight.",
      "Micro-tilt hero showcase frame using pointer-tracked transform inside prefers-reduced-motion guards.",
    ],
  },
  {
    id: "paper-print",
    re: /\b(?:paper|sketch|notebook|looseleaf|hand-drawn|journal|cbse|project|school|poster)\b/,
    name: "Warm Ink & Archival Paper",
    paletteTokens: { surface: "#faf7f2", ink: "#1c1917", accent: "#b45309", muted: "#e7e0d4" },
    typographyPairing: "Newsreader / Instrument Serif display + IBM Plex Sans body + monospace captions",
    motionCurve: "cubic-bezier(0.25, 0.8, 0.25, 1) (stroke-draw reveals, zero bouncy overshoot)",
    pillarBlend: ["Taste", "UI", "Projects"],
    remixIdeas: [
      "Editorial index ruler with hairline border rules, margin callouts, and tabular-nums figure labels.",
      "Hand-drawn SVG callout connectors with stroke-dashoffset progressive reveal on scroll.",
    ],
  },
  {
    id: "dark-editorial",
    re: /\b(?:linear|dark|terminal|devtools|cli|ascii|cyber|monochrome)\b/,
    name: "High-Contrast Dark Editorial",
    paletteTokens: { surface: "#0b0d10", ink: "#f3f4f6", accent: "#38bdf8", muted: "rgba(255,255,255,0.08)" },
    typographyPairing: "Geist / Space Grotesk tight-tracked display + Inter body + JetBrains Mono code",
    motionCurve: "cubic-bezier(0.16, 1, 0.3, 1) (180ms crisp command-palette transitions)",
    pillarBlend: ["Taste", "UI", "Motion"],
    remixIdeas: [
      "1px hairline bento grid with keyboard command palette (Cmd+K) and live focus ring telemetry.",
      "Subtle monospace status ticker or animated ASCII hairline divider.",
    ],
  },
  {
    id: "webgl-spatial",
    re: /\b(?:3d|spatial|world|webgl|threejs|shader|glsl|immersive|volumetric|clouds)\b/,
    name: "Spatial Canvas & Restraint HUD",
    paletteTokens: { surface: "#07090f", ink: "#eef2ff", accent: "#818cf8", muted: "rgba(129,140,248,0.14)" },
    typographyPairing: "Syne / Clash Display hero + Inter HUD + JetBrains Mono camera coords",
    motionCurve: "damped lerp(0.08) camera easing synced with ScrollTrigger / ViewTransition phases",
    pillarBlend: ["Taste", "Texture", "Worlds"],
    remixIdeas: [
      "Full-bleed shader canvas locked at dpr <= 2 framed by minimal pinned HUD typography.",
      "Kubelka-Munk physical pigment gradient skybox with pointer-reactive rim lighting.",
    ],
  },
];

function buildCreativeBrief(demandText = "") {
  const lower = demandText.toLowerCase();
  const matched = CREATIVE_DIRECTIONS.find((d) => d.re.test(lower));
  if (matched) return matched;
  return {
    id: "product-editorial",
    name: "Intentional Product Editorial",
    paletteTokens: { surface: "#fcfcfd", ink: "#111827", accent: "#2563eb", muted: "#f1f5f9" },
    typographyPairing: "Bricolage Grotesque / Instrument Sans display + Inter body + JetBrains Mono metrics",
    motionCurve: "cubic-bezier(0.22, 1, 0.36, 1) (220ms compositor-only transform & opacity transitions)",
    pillarBlend: ["Taste", "UI", "Motion"],
    remixIdeas: [
      "Asymmetric split hero anchored by one live interactive product preview instead of generic 3-card clutter.",
      "Shared-element ViewTransition state choreography + tabular-nums KPI counter strip.",
    ],
  };
}

export function buildAntiSlopAndMasteryContract({
  demandText = "",
  availableSkillNames = [],
  availableSkills = [],
  noTaste = false,
} = {}) {
  const lower = String(demandText || "").toLowerCase();
  const isTrivial = TRIVIAL_EDIT_RE.test(lower);
  const hasUserSurface = !isTrivial && USER_SURFACE_RE.test(lower);
  const hasBackendSurface = !isTrivial && BACKEND_SURFACE_RE.test(lower);
  const hasSecuritySurface = !isTrivial && SECURITY_TRIGGER_RE.test(lower);

  const availSet = new Set();
  for (const n of availableSkillNames) availSet.add(String(n).toLowerCase());
  for (const s of availableSkills) availSet.add((s.nameLower || s.name || "").toLowerCase());

  const blendedSkills = noTaste ? [] : BLEND_TASTE_CANDIDATES.filter((n) => availSet.has(n));
  const antiSlopActive = !noTaste && hasUserSurface;
  const creativeBrief = antiSlopActive ? buildCreativeBrief(demandText) : null;
  const artDirection = creativeBrief ? creativeBrief.name : null;

  const frontendRecipe = antiSlopActive
    ? [
        `Art Direction (${creativeBrief.name}): Palette surface=${creativeBrief.paletteTokens.surface}, ink=${creativeBrief.paletteTokens.ink}, accent=${creativeBrief.paletteTokens.accent}; pillars=${creativeBrief.pillarBlend.join("+")}.`,
        `Typography & Motion: ${creativeBrief.typographyPairing}; timing=${creativeBrief.motionCurve}.`,
        `Creative Remix: ${creativeBrief.remixIdeas[0]}`,
        "States & Browser Proof: Isolate client effects in leaf boundaries, wrap motion in prefers-reduced-motion, ship loading/empty/error/mobile states, and verify zero console errors.",
      ]
    : [];

  const backendRecipe = hasBackendSurface
    ? [
        "Contracts: Validate request inputs at API boundaries and share typed response schemas across client and server.",
        "Data & Scale: Use parameterized queries, cursor pagination, explicit indexes, and idempotency keys on side effects.",
        "Error Discipline: Propagate typed errors without empty catch blocks, bound external timeouts, and redact secrets in logs.",
      ]
    : [];

  const securityDisciplineGates = [];
  if (hasSecuritySurface) {
    securityDisciplineGates.push(
      "Secret Shield: Keep API keys, Stripe/DB secrets, and private tokens server-only in .env.local + .gitignore (never NEXT_PUBLIC_*)."
    );
    securityDisciplineGates.push(
      "OWASP Authz & Transport: Enforce session + ownership checks before mutations, verify HMAC webhook signatures + timestamps, and avoid wildcard '*' CORS with credentials."
    );
    if (/\b(?:upload|svg|avatar|file|multipart|xss|html|sanitize)\b/i.test(lower)) {
      securityDisciplineGates.push(
        "Upload & XSS Shield: Enforce MIME + byte-size caps, strip scripts/handlers from SVG/HTML, and encode dynamic output."
      );
    }
    if (/\b(?:redirect|ssrf|url|fetch|webhook|proxy)\b/i.test(lower)) {
      securityDisciplineGates.push(
        "SSRF & Redirect Guard: Validate outbound URLs against explicit scheme/host allowlists and block private/link-local IPs."
      );
    }
  }

  return {
    antiSlopActive,
    independentFallbackUsed: antiSlopActive && blendedSkills.length === 0,
    artDirection,
    creativeBrief,
    blendedSkills,
    frontendRecipe,
    backendRecipe,
    securityDisciplineGates,
    architecturePrinciples:
      hasUserSurface || hasBackendSurface
        ? ["Maintain unidirectional dependency flow and split >400-line monoliths cleanly."]
        : [],
  };
}

export function matchCraftCatalog(demandText = "", availableSkills = [], limit = 6) {
  const lower = String(demandText || "").toLowerCase();
  if (!lower || TRIVIAL_EDIT_RE.test(lower)) return [];

  const catalog = loadCraftCatalog();
  const availSet = new Set(availableSkills.map((s) => (s.nameLower || s.name || "").toLowerCase()));
  const hits = [];

  for (const item of catalog.items || []) {
    let score = 0;
    for (const trig of item.triggers || []) {
      if (lower.includes(trig.toLowerCase())) score += 1;
    }
    if (score === 0) continue;

    const installedSkills = (item.skillNames || []).filter((sn) => availSet.has(sn.toLowerCase()));
    const installedLocally = installedSkills.length > 0;
    const refRepo = item.repo || "";
    const usageHint = installedLocally
      ? `Installed locally (${installedSkills.join(", ")}).`
      : refRepo
        ? `External reference (${refRepo}): vet via \`node scripts/skill-audit.mjs --vet ${refRepo}\` before use.`
        : `External reference (${item.url || item.name}).`;

    hits.push({
      id: item.id,
      pillar: item.pillar,
      name: item.name,
      url: item.url,
      repo: refRepo,
      installedLocally,
      installedSkills,
      summary: item.summary,
      usageHint,
      _score: score + (installedLocally ? 0.5 : 0),
    });
  }

  hits.sort((a, b) => b._score - a._score);
  return hits.slice(0, limit).map(({ _score, ...rest }) => rest);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let demandFile = "";
  let noTaste = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--demand-file" && i + 1 < argv.length) demandFile = argv[++i];
    else if (argv[i] === "--no-taste") noTaste = true;
  }
  if (!demandFile) {
    console.log("Usage: node scripts/craft-mastery.mjs --demand-file <txt> [--no-taste]");
    process.exit(0);
  }
  const text = fs.readFileSync(path.resolve(demandFile), "utf8");
  console.log(
    JSON.stringify(
      {
        masteryContract: buildAntiSlopAndMasteryContract({ demandText: text, noTaste }),
        recommendedCraftStack: matchCraftCatalog(text, []),
      },
      null,
      2
    )
  );
}
