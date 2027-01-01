import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  correctTokenTypos,
  decodeHumanDemand,
  detectWorkspaceSignals,
  expandConcepts,
  extractBodyMetadata,
  inspectEntries,
  parseFrontmatter,
  runDiscovery,
  scanAgents,
  scanRules,
  scanSkills,
  scoreEntry,
} from "../scripts/discover-skills.mjs";

describe("parseFrontmatter", () => {
  it("handles BOM, CRLF, folded scalars, inline comments, and case-insensitive booleans", () => {
    const raw =
      "\uFEFF---\r\n" +
      "name: test-skill # trailing comment\r\n" +
      "disable-model-invocation: True # user only\r\n" +
      "description: >-\r\n" +
      "  Use when debugging flaky\r\n" +
      "  API sessions.\r\n" +
      "---\r\n\r\n# Body\r\n";
    const fm = parseFrontmatter(raw);
    assert.equal(fm.name, "test-skill");
    assert.equal(fm["disable-model-invocation"].toLowerCase(), "true");
    assert.equal(fm.description, "Use when debugging flaky API sessions.");
  });

  it("handles multiline double-quoted descriptions with escaped quotes", () => {
    const raw =
      '---\nname: quote-skill\ndescription: "Use when \\"fast\\" checks\n  are required"\n---\n';
    const fm = parseFrontmatter(raw);
    assert.equal(fm.name, "quote-skill");
    assert.equal(fm.description, 'Use when "fast" checks are required');
  });
});

describe("extractBodyMetadata", () => {
  it("extracts headings and cross-skill references from markdown body", () => {
    const body = [
      "# Systematic Debugging",
      "## Phase 1: Root Cause",
      "REQUIRED SUB-SKILL: Use `superpowers:test-driven-development` and see [root-cause](references/root-cause.md).",
      "### Step 2",
      "Pair with `diagnosing-bugs` if flaky.",
    ].join("\n");
    const meta = extractBodyMetadata(body);
    assert.ok(meta.headings.includes("Systematic Debugging"));
    assert.ok(meta.headings.includes("Phase 1: Root Cause"));
    assert.ok(meta.crossRefs.includes("superpowers:test-driven-development"));
    assert.ok(meta.crossRefs.includes("references/root-cause.md"));
  });
});

describe("scoreEntry precision and concept expansion", () => {
  it("prevents short-token substring pollution on go/ai/ui/sql/api", () => {
    const noisy = {
      kind: "skill",
      name: "algorithm-runner",
      description: "An algorithm going smoothly with built-in captain logic.",
      headings: [],
      source: "plugin:misc",
      tier: "plugin",
    };
    const real = {
      kind: "skill",
      name: "go-patterns",
      description: "Idiomatic Go concurrency and error handling.",
      headings: ["Channels"],
      source: "plugin:ecc",
      tier: "plugin",
    };
    assert.equal(scoreEntry(noisy, { primary: ["go"], expanded: [] }).score, 0);
    assert.ok(scoreEntry(real, { primary: ["go"], expanded: [] }).score > 0);
  });

  it("matches inflections symmetrically for brainstorm/debug/verify", () => {
    const brainstorm = {
      kind: "skill",
      name: "brainstorming",
      description: "Explore user intent before implementation.",
      headings: [],
      source: "plugin:superpowers",
      tier: "plugin",
    };
    const debug = {
      kind: "skill",
      name: "systematic-debugging",
      description: "Root cause investigation before fixes.",
      headings: [],
      source: "plugin:superpowers",
      tier: "plugin",
    };
    assert.ok(scoreEntry(brainstorm, { primary: ["brainstorm"], expanded: [] }).score >= 8);
    assert.ok(scoreEntry(debug, { primary: ["debug"], expanded: [] }).score >= 8);
  });

  it("expands demand symptoms into technical concepts", () => {
    const res = expandConcepts(["slow flaky auth"]);
    assert.ok(res.primary.includes("slow"));
    assert.ok(res.primary.includes("flaky"));
    assert.ok(res.expanded.includes("performance"));
    assert.ok(res.expanded.includes("debug"));
    assert.ok(res.expanded.includes("security"));
  });

  it("corrects human transpositions and misspellings via Damerau-Levenshtein", () => {
    const vocab = new Set([
      "temporal",
      "workflow",
      "retries",
      "postgres",
      "security",
      "cloudflare",
      "debug",
      "flaky",
    ]);
    const res = correctTokenTypos(
      ["temproal", "workflo", "reties", "postrges", "secrutiy", "cloduflare", "deubg", "flkay"],
      vocab
    );
    assert.ok(res.corrected.includes("temporal"));
    assert.ok(res.corrected.includes("workflow"));
    assert.ok(res.corrected.includes("retries"));
    assert.ok(res.corrected.includes("postgres"));
    assert.ok(res.corrected.includes("security"));
    assert.ok(res.corrected.includes("cloudflare"));
    assert.ok(res.corrected.includes("debug"));
    assert.ok(res.corrected.includes("flaky"));
    assert.ok(res.corrections.length >= 6);
  });

  it("decodes vague, typo-heavy human prompts into clarity level and structured facets", () => {
    const vocab = new Set([
      "temporal",
      "workflow",
      "retries",
      "debug",
      "flaky",
      "security",
      "auth",
      "performance",
      "brainstorm",
    ]);
    const vague = decodeHumanDemand(
      "bro idk how to xplain it proprly tbh, our logni and postrges checkout stuf keeps actng weird and laggy when ppl click pay, and maybe we need kafak retirs or somthing??",
      new Set([...vocab, "login", "postgres", "kafka", "checkout", "explain", "properly", "stuff", "acting", "something"])
    );
    assert.equal(vague.clarity, "HIGH_FOG");
    assert.ok(vague.interpretedTokens.includes("kafka"));
    assert.ok(vague.interpretedTokens.includes("retries"));
    assert.ok(vague.interpretedTokens.includes("postgres"));
    assert.ok(!vague.interpretedTokens.includes("stuf"));
    assert.ok(!vague.interpretedTokens.includes("actng"));
    assert.ok(!vague.interpretedTokens.includes("somthing"));
    assert.ok(vague.facets.some((f) => f.includes("brainstorm") || f.includes("ambiguous")));
    assert.ok(vague.facets.some((f) => f.includes("flaky") || f.includes("debug")));
    assert.ok(vague.facets.some((f) => f.includes("auth") || f.includes("security")));
    assert.ok(vague.clarifyingPrompts.length >= 1);

    const creative = decodeHumanDemand(
      "use the best skills too make the website look super cool",
      new Set([...vocab, "website", "frontend", "design", "motion", "animation", "react"])
    );
    assert.equal(creative.intentMode, "PROACTIVE_CRAFT_ELEVATION");
    assert.equal(creative.clarity, "CREATIVE_OPEN");
    assert.equal(creative.clarifyingPrompts.length, 0);
    assert.ok(creative.facets.some((f) => f.includes("frontend") && f.includes("design")));
    assert.ok(creative.facets.some((f) => f.includes("motion") && f.includes("animation")));
  });
});

describe("fixture workspace fingerprinting, scanning, dedupe, exclude, and inspect", () => {
  let tmpRoot;
  let repoDir;
  let homeDir;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-harnesser-test-"));
    repoDir = path.join(tmpRoot, "repo");
    homeDir = path.join(tmpRoot, "home");

    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "wrangler.jsonc"), "{}\n");
    fs.writeFileSync(
      path.join(repoDir, "package.json"),
      JSON.stringify({
        dependencies: { next: "15.0.0", react: "19.0.0" },
        devDependencies: { vitest: "2.0.0", typescript: "5.7.0" },
      })
    );

    // Workspace skill overrides global skill of the same name
    const wsSkillDir = path.join(repoDir, ".agents", "skills", "security-review");
    fs.mkdirSync(path.join(wsSkillDir, "references"), { recursive: true });
    fs.mkdirSync(path.join(wsSkillDir, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(wsSkillDir, "references", "checklist.md"), "# Checklist\n");
    fs.writeFileSync(
      path.join(wsSkillDir, "SKILL.md"),
      "---\nname: security-review\ndescription: Workspace security checklist for Next.js auth.\n---\n# Workspace Security\n## Auth Checks\n"
    );

    // Workspace rule with same name does not collide with skill namespace
    const wsRuleDir = path.join(repoDir, ".agents", "rules");
    fs.mkdirSync(wsRuleDir, { recursive: true });
    fs.writeFileSync(
      path.join(wsRuleDir, "security-review.md"),
      "# Rule: Always validate cookies.\n"
    );

    // Global skill shadowed by workspace
    const globalSkillDir = path.join(homeDir, ".gemini", "config", "skills", "security-review");
    fs.mkdirSync(globalSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(globalSkillDir, "SKILL.md"),
      "---\nname: security-review\ndescription: Global security checklist.\n---\n"
    );

    // Plugin skills (cloudflare + django trap) and agent
    const cfSkillDir = path.join(
      homeDir,
      ".gemini",
      "config",
      "plugins",
      "cloudflare",
      "skills",
      "nextjs-on-cloudflare"
    );
    fs.mkdirSync(cfSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(cfSkillDir, "SKILL.md"),
      "---\nname: nextjs-on-cloudflare\ndescription: Deploy Next.js apps on Cloudflare Workers.\n---\n# Next.js on Cloudflare\nREQUIRED SUB-SKILL: `workers-best-practices`\n"
    );

    const djSkillDir = path.join(
      homeDir,
      ".gemini",
      "config",
      "plugins",
      "ecc",
      "skills",
      "django-security"
    );
    fs.mkdirSync(djSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(djSkillDir, "SKILL.md"),
      "---\nname: django-security\ndescription: Django auth and security checklist.\n---\n"
    );

    const agentDir = path.join(homeDir, ".gemini", "config", "plugins", "ecc", "agents");
    fs.mkdirSync(agentDir, { recursive: true });
    fs.writeFileSync(
      path.join(agentDir, "security-reviewer.md"),
      "---\nname: security-reviewer\ndescription: Reviews code for OWASP and auth vulnerabilities.\n---\n# Security Reviewer\n"
    );
  });

  after(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("detects workspace stack markers and ignores malformed json", () => {
    const signals = detectWorkspaceSignals(repoDir);
    assert.ok(signals.detectedTags.includes("cloudflare"));
    assert.ok(signals.detectedTags.includes("nextjs"));
    assert.ok(signals.detectedTags.includes("vitest"));
    assert.ok(signals.suggestedExcludes.includes("django"));

    const badDir = path.join(tmpRoot, "bad-repo");
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, "package.json"), "{broken json");
    const badSignals = detectWorkspaceSignals(badDir);
    assert.deepEqual(badSignals.detectedTags, []);

    const pyDir = path.join(tmpRoot, "py-repo");
    fs.mkdirSync(pyDir, { recursive: true });
    fs.writeFileSync(
      path.join(pyDir, "pyproject.toml"),
      '[project]\ndependencies = ["fastapi", "asyncpg", "pytest"]\n'
    );
    const pySignals = detectWorkspaceSignals(pyDir);
    assert.ok(pySignals.detectedTags.includes("python"));
    assert.ok(pySignals.detectedTags.includes("fastapi"));
    assert.ok(pySignals.detectedTags.includes("postgres"));
    assert.ok(pySignals.suggestedExcludes.includes("quarkus"));
    assert.ok(pySignals.suggestedExcludes.includes("perl"));
  });

  it("scans skills, rules, and agents cleanly with precedence and asset inventory", () => {
    const { skills, shadowed } = scanSkills([
      { tier: "workspace", source: "workspace", dir: path.join(repoDir, ".agents", "skills") },
      { tier: "global", source: "global:.gemini/config", dir: path.join(homeDir, ".gemini", "config", "skills") },
    ]);
    assert.equal(skills.length, 1);
    assert.equal(skills[0].source, "workspace");
    assert.equal(shadowed.length, 1);
    assert.deepEqual(skills[0].assets, ["references", "scripts"]);

    const { rules } = scanRules([
      { tier: "workspace", source: "workspace", dir: path.join(repoDir, ".agents", "rules") },
    ]);
    assert.equal(rules.length, 1);
    assert.equal(rules[0].kind, "rule");

    const { agents } = scanAgents([
      { tier: "plugin", source: "plugin:ecc", dir: path.join(homeDir, ".gemini", "config", "plugins", "ecc", "agents") },
    ]);
    assert.equal(agents.length, 1);
    assert.equal(agents[0].kind, "agent");
  });

  it("supports --detect, --facets, --dedupe, --exclude, --include-rules, --include-agents, and --inspect", () => {
    const report = runDiscovery(
      [
        "--cwd",
        repoDir,
        "--detect",
        "--facets",
        "--dedupe",
        "--exclude",
        "django",
        "--include-rules",
        "--include-agents",
        "--json",
        "security auth",
        "nextjs cloudflare security",
      ],
      { homeDir }
    );
    assert.ok(report.workspaceSignals.detectedTags.includes("cloudflare"));
    const allNames = report.facets.flatMap((f) => f.results.map((r) => `${r.kind}:${r.name}`));
    assert.ok(!allNames.includes("skill:django-security"));
    // Cross-facet dedupe: security-review won facet 1, should not repeat in facet 2
    const facet2Names = report.facets[1].results.map((r) => `${r.kind}:${r.name}`);
    assert.ok(!facet2Names.includes("skill:security-review"));
    assert.ok(allNames.includes("agent:security-reviewer"));
    assert.ok(allNames.includes("rule:security-review"));

    const inspectReport = runDiscovery(
      ["--cwd", repoDir, "--inspect", "nextjs-on-cloudflare", "--json"],
      { homeDir }
    );
    assert.equal(inspectReport.inspections.length, 1);
    assert.ok(inspectReport.inspections[0].crossRefs.includes("workers-best-practices"));
  });
});
