/**
 * V6 Anti-Slop, Defense-in-Depth Security & Full-Stack Mastery Guard:
 * - Always-on for user-facing surfaces (--no-taste opt-out) WITHOUT single-skill lock-in
 * - Form-matched invariants: positive recipes for shaping (UI/backend/arch),
 *   strict stop-gates for hard security & data-loss failures.
 */

const USER_SURFACE_RE =
  /\b(ui|ux|frontend|website|site|webpage|landing|dashboard|portfolio|page|component|modal|form|navbar|sidebar|slide|slides|ppt|poster|readme|docs|markdown|copy|app|saas|react|nextjs|vue|css|tailwind)\b/i;

const BACKEND_SURFACE_RE =
  /\b(api|backend|server|endpoint|route|express|fastify|hono|database|postgres|prisma|drizzle|sql|sqli|webhook|stripe|auth|oauth|jwt|rbac|worker|queue|graphql|rest|fetch|ssrf|xss|csrf|idor|upload)\b/i;

const SECURITY_TRIGGER_RE =
  /(?:\b(?:auth|login|session|cookie|jwt|oauth|rbac|secret|key|token|stripe|payment|billing|webhook|cors|sql|sqli|ssrf|xss|csrf|idor|rce|injection|sanitize|svg|upload|fetch|url|redirect|admin|tenant|public|api|express|fastify|hono)\b|(?:^|[^a-z0-9])\.env(?:\.[a-z0-9._-]+)?\b|[a-z0-9]+(?:_[a-z0-9]+)*_(?:key|secret|token|password|url|credential|pass)(?:_[a-z0-9]+)?\b|\b(?:secret|private|api|access|service_role|database|postgres|supabase|openai|stripe|jwt)[_-]?(?:key|secret|token|url|password)\b)/i;

const DESTRUCTIVE_RE =
  /\b(drop|truncate|reset|force[- ]reset|delete\s+all|overwrite|migrate\s+db|schema)\b/i;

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

function chooseArtDirection(demandText = "") {
  const lower = demandText.toLowerCase();
  if (/\b(liquid|glass|apple|macos|blur|lens)\b/.test(lower)) return "Refracting Tactile Glass (high-contrast ink over translucent layered panes)";
  if (/\b(paper|sketch|notebook|looseleaf|hand-drawn|journal)\b/.test(lower)) return "Warm Ink & Paper (crisp hairline borders, paper grain, tabular accents)";
  if (/\b(linear|dark|terminal|devtools|cli|ascii|cyber)\b/.test(lower)) return "High-Contrast Dark Editorial (sharp 1px borders, monochrome + 1 restrained signal color)";
  if (/\b(3d|spatial|world|webgl|threejs|shader|immersive)\b/.test(lower)) return "Spatial Canvas & Restraint HUD (depth-first 3D viewport framed by clean editorial chrome)";
  return "Intentional Product Editorial (domain-specific palette, clear typographic hierarchy, measured whitespace)";
}

export function buildAntiSlopAndMasteryContract({
  demandText = "",
  availableSkillNames = [],
  availableSkills = [],
  noTaste = false,
} = {}) {
  const lower = (demandText || "").toLowerCase();
  const hasUserSurface = USER_SURFACE_RE.test(lower);
  const hasBackendSurface = BACKEND_SURFACE_RE.test(lower);
  const hasSecuritySurface = SECURITY_TRIGGER_RE.test(lower);
  const hasDestructiveSurface = DESTRUCTIVE_RE.test(lower);

  const availSet = new Set();
  for (let i = 0; i < availableSkillNames.length; i += 1) {
    availSet.add(availableSkillNames[i].toLowerCase());
  }
  for (let i = 0; i < availableSkills.length; i += 1) {
    const s = availableSkills[i];
    availSet.add(s.nameLower || s.name.toLowerCase());
  }
  const blendedSkills = noTaste ? [] : BLEND_TASTE_CANDIDATES.filter((n) => availSet.has(n));
  const antiSlopActive = !noTaste && hasUserSurface;

  const artDirection = antiSlopActive ? chooseArtDirection(demandText) : null;

  // Positive structural recipes for UI/Backend shaping (no weak prohibition lists)
  const frontendRecipe = antiSlopActive
    ? [
        `Art Direction: Build with ${artDirection} — one dominant visual anchor, deliberate asymmetric spacing, and at most one cohesive accent hue.`,
        "Typography & Copy: Pair explicit display + body/mono weights, apply font-variant-numeric: tabular-nums on metrics, use crisp domain-authentic copy and curly punctuation.",
        "Motion & Interactive States: Isolate client effects in 'use client' leaf boundaries, animate only transform/opacity inside prefers-reduced-motion guards, and ship complete loading, empty, error, focus-visible, and mobile responsive states.",
        "Browser Click Proof: Verify interactive flows, keyboard nav, and zero console errors on desktop + mobile viewports before finishing.",
      ]
    : [];

  const backendRecipe = hasBackendSurface
    ? [
        "Boundaries & Contracts: Validate all request payloads at the boundary (Zod/Pydantic) and share typed response contracts across client and server.",
        "Data & Scale: Use parameterized queries, cursor pagination, explicit indexes, and batched joins (zero N+1 loops) with transactional outbox or idempotency keys on side effects.",
        "Error & Ops Discipline: Propagate typed explicit errors (zero silent empty catch blocks), bound external call timeouts, and redact PII/secrets in structured logs.",
      ]
    : [];

  // Hard stop-gates strictly for high-consequence discipline failures
  const securityDisciplineGates = [];
  if (hasSecuritySurface) {
    securityDisciplineGates.push(
      "Secret-Leak Shield: Never place API keys, Stripe/DB secrets, or private tokens in client bundles (NEXT_PUBLIC_* / frontend JS); load exclusively on the server via .env.local + .gitignore."
    );
    securityDisciplineGates.push(
      "OWASP Authz & Transport Gate: Enforce session + tenant ownership checks (IDOR) before every mutation, verify HMAC + timestamp replay on webhooks, and lock CORS/cookies (explicit origins, HttpOnly; Secure; SameSite — never wildcard '*' with credentials)."
    );
    if (/\b(upload|svg|avatar|file|multipart|xss|html|sanitize)\b/i.test(lower)) {
      securityDisciplineGates.push(
        "Upload & XSS Shield: Enforce MIME + byte-size caps, strip <script>/onload handlers from uploaded SVG/HTML, and HTML-encode dynamic outputs."
      );
    }
    if (/\b(redirect|ssrf|url|fetch|webhook|proxy)\b/i.test(lower)) {
      securityDisciplineGates.push(
        "SSRF & Open-Redirect Guard: Validate outbound URLs and redirect targets against explicit domain/scheme allowlists; block private/link-local IPs (169.254.0.0/16, 127.0.0.0/8)."
      );
    }
  }
  if (hasDestructiveSurface) {
    securityDisciplineGates.push(
      "Destructive Data Gate: Use additive two-phase migrations and capture a rollback checkpoint before schema drops or multi-file overwrites."
    );
  }

  return {
    antiSlopActive,
    independentFallbackUsed: antiSlopActive && blendedSkills.length === 0,
    artDirection,
    blendedSkills,
    frontendRecipe,
    backendRecipe,
    securityDisciplineGates,
    architecturePrinciples:
      hasUserSurface || hasBackendSurface
        ? ["Maintain unidirectional dependency flow (UI -> Application/Hooks -> Domain -> Infra); avoid circular imports and split >400-line monoliths."]
        : [],
  };
}
