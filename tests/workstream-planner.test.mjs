import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildVocabulary,
  correctTokenTypos,
  detectWorkspaceSignals,
} from "../scripts/discover-skills.mjs";
import { decideHarness } from "../scripts/decide-harness.mjs";

import {
  assessProjectComplexity,
  buildWorkstreamBlueprint,
  completeCheckpointWave,
  loadCheckpoint,
  resolveCheckpointPath,
  saveCheckpoint,
} from "../scripts/workstream-planner.mjs";

describe("V5 big complex project orchestration: monorepo, traps, waves, checkpoints", () => {
  it("detects monorepo sub-packages, infra signals, migration dirs, and aggregated verifyCommands", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v5-mono-"));
    try {
      fs.mkdirSync(path.join(tmp, ".git"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "pnpm-workspace.yaml"), "packages:\n  - 'apps/*'\n  - 'services/*'\n");
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({ name: "root", private: true, scripts: { test: "turbo run test", build: "turbo run build" } })
      );

      const webDir = path.join(tmp, "apps", "web");
      fs.mkdirSync(webDir, { recursive: true });
      fs.writeFileSync(
        path.join(webDir, "package.json"),
        JSON.stringify({ name: "@acme/web", dependencies: { react: "19.0.0", next: "15.0.0" }, scripts: { test: "vitest run" } })
      );

      const apiDir = path.join(tmp, "services", "billing-api");
      fs.mkdirSync(apiDir, { recursive: true });
      fs.writeFileSync(
        path.join(apiDir, "package.json"),
        JSON.stringify({ name: "@acme/billing-api", dependencies: { stripe: "17.0.0", pg: "8.13.0" } })
      );

      fs.mkdirSync(path.join(tmp, "prisma", "migrations"), { recursive: true });
      fs.mkdirSync(path.join(tmp, ".github", "workflows"), { recursive: true });
      fs.writeFileSync(path.join(tmp, ".github", "workflows", "ci.yml"), "name: CI\n");
      fs.writeFileSync(path.join(tmp, "Dockerfile"), "FROM node:22-alpine\n");

      const ws = detectWorkspaceSignals(tmp);
      assert.equal(ws.repoScale, "monorepo");
      assert.ok(ws.packageCount >= 2);
      assert.ok(ws.packages.some((p) => p.name === "@acme/web"));
      assert.ok(ws.packages.some((p) => p.name === "@acme/billing-api"));
      assert.ok(ws.detectedTags.includes("react"));
      assert.ok(ws.detectedTags.includes("postgres"));
      assert.ok(ws.infraSignals.includes("Dockerfile"));
      assert.ok(ws.infraSignals.includes(".github/workflows"));
      assert.ok(ws.migrationDirs.some((m) => m.includes("migrations")));
      assert.ok(ws.verifyCommands.some((c) => c.includes("npm test")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("never corrupts REST to rust or architecture terms like transactions, coupling, outbox", () => {
    const vocab = buildVocabulary([
      { name: "rust-build-resolver", nameTokens: ["rust", "build", "resolver"] },
      { name: "rust-reviewer", nameTokens: ["rust", "reviewer"] },
      { name: "database-migrations", nameTokens: ["database", "migrations"] },
    ]);
    const res = correctTokenTypos(
      ["migrate", "legacy", "rest", "endpoints", "transactions", "coupling", "circular", "outbox", "tracing", "canary"],
      vocab
    );
    assert.deepEqual(res.corrections, []);
    assert.ok(res.corrected.includes("rest"));
    assert.ok(!res.corrected.includes("rust"));
  });

  it("routes multi-subsystem prompts to DEEP_ORCHESTRATED with 3-wave workstreams and blocks ML/audit traps", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v5-deep-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    const cacheDir = path.join(tmp, ".cache");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, "turbo.json"), "{}\n");
    fs.mkdirSync(path.join(repo, "apps", "web"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "apps", "web", "package.json"),
      JSON.stringify({ name: "@app/web", dependencies: { react: "19.0.0" } })
    );
    fs.mkdirSync(path.join(repo, "services", "api"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "services", "api", "package.json"),
      JSON.stringify({ name: "@app/api", dependencies: { pg: "8.13.0", stripe: "17.0.0" } })
    );
    fs.mkdirSync(path.join(repo, "prisma", "migrations"), { recursive: true });
    fs.writeFileSync(path.join(repo, "Dockerfile"), "FROM node:22\n");

    const add = (kind, name, desc, body = "") => {
      if (kind === "skill") {
        const d = path.join(home, ".gemini", "config", "plugins", "ecc", "skills", name);
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\n${body || `# ${name}\n1. Follow ${name} practices.\n`}`);
      } else {
        const d = path.join(home, ".gemini", "config", "plugins", "ecc", kind === "rule" ? "rules" : "agents");
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, `${name}.md`), `---\nname: ${name}\ndescription: ${desc}\n---\n# ${name}\n`);
      }
    };

    add("skill", "writing-plans", "Use when planning multi-step complex projects.");
    add("skill", "architecture-decision-records", "Use when making key architecture decisions.");
    add("skill", "postgres-patterns", "Use for PostgreSQL schema design and query optimization.");
    add("skill", "database-migrations", "Use for zero-downtime Postgres database migrations.");
    add("skill", "backend-patterns", "Use when designing backend API services and Stripe webhook workers.");
    add("skill", "frontend-design-direction", "Use for React UI analytics dashboard design.");
    add("skill", "docker-patterns", "Use for Docker container builds and OpenTelemetry tracing infra.");
    add("skill", "security-review", "Use when handling auth, RBAC, Stripe billing, or secrets.");
    add("skill", "e2e-testing", "Use for Playwright E2E testing across workflows.");
    add("skill", "verification-before-completion", "Use before claiming complex work complete.");
    add("skill", "pytorch-patterns", "PyTorch neural network tensor training patterns.");
    add("skill", "gateguard", "Click-path gateguard tool.");
    add("skill", "click-path-audit", "Marketing click path audit.");
    add("skill", "rust-build-resolver", "Fix Cargo Rust compilation errors.");
    add("agent", "database-reviewer", "Postgres schema and migration reviewer.");
    add("agent", "security-reviewer", "Auth, billing, and API security reviewer.");
    add("agent", "architect", "System architecture and monorepo reviewer.");
    add("agent", "e2e-runner", "Playwright E2E test runner.");

    try {
      const res = await decideHarness([], {
        demand: "build a multi-tenant SaaS with Stripe billing, webhook workers, RBAC auth, Postgres migrations, React analytics dashboard, REST endpoints, and Docker tracing",
        cwd: repo,
        homeDir: home,
        cacheDir,
        model: "deepseek-r1",
        remote: false,
      });

      assert.equal(res.executionMode, "DEEP_ORCHESTRATED");
      assert.ok(res.workstreamBlueprint);
      assert.equal(res.workstreamBlueprint.complexity.isComplexProject, true);
      assert.ok(res.workstreamBlueprint.waves.length === 3);

      const wave0 = res.workstreamBlueprint.waves[0];
      const wave1 = res.workstreamBlueprint.waves[1];
      const wave2 = res.workstreamBlueprint.waves[2];
      assert.equal(wave0.id, "wave-0");
      assert.equal(wave1.id, "wave-1");
      assert.equal(wave2.id, "wave-2");
      assert.ok(wave1.workstreams.length >= 3, `Expected >=3 subsystem workstreams in wave-1, got ${wave1.workstreams.length}`);
      assert.ok(wave1.workstreams.some((w) => w.parallelizable === true));
      assert.ok(
        wave1.workstreams.some((w) => w.scopeContract && w.scopeContract.includes("@app/")),
        "Expected concrete monorepo package scopes bound into Wave 1 workstreams"
      );
      assert.ok(!res.core.some((c) => /pytorch|gateguard|click-path|rust-build/i.test(c.name)));

      // Compact model safety: must force sequential single-workstream slicing without subagents
      const compactRes = await decideHarness([], {
        demand: "build a multi-tenant SaaS with Stripe billing, webhook workers, RBAC auth, Postgres migrations, React analytics dashboard, and Docker tracing",
        cwd: repo,
        homeDir: home,
        cacheDir,
        model: "gpt-4o-mini",
        remote: false,
      });
      assert.equal(compactRes.executionMode, "DEEP_ORCHESTRATED");
      assert.ok(compactRes.workstreamBlueprint.waves[1].workstreams.every((w) => w.parallelizable === false));

      // Out-of-tree checkpoint lifecycle: repo tree stays untouched
      const cpRes = await decideHarness([], {
        demand: "build a multi-tenant SaaS with Stripe billing, RBAC auth, Postgres migrations, and React dashboard",
        cwd: repo,
        homeDir: home,
        cacheDir,
        checkpoint: true,
        remote: false,
      });
      assert.ok(cpRes.checkpointState);
      assert.equal(cpRes.checkpointState.waves[0].status, "in_progress");
      const cpPath = resolveCheckpointPath(cacheDir, repo);
      assert.ok(cpPath.startsWith(cacheDir), "Checkpoint must default inside cacheDir, not repo");
      const afterW0 = completeCheckpointWave(cpPath, "wave-0");
      assert.equal(afterW0.waves[0].status, "done");
      assert.equal(afterW0.waves[1].status, "in_progress");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("loads curated 5-pillar craft catalog for creative prompts without cluttering backend tasks", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v5-craft-cat-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(path.join(home, ".gemini", "config", "skills", "unslop"), { recursive: true });
    fs.writeFileSync(
      path.join(home, ".gemini", "config", "skills", "unslop", "SKILL.md"),
      "---\nname: unslop\ndescription: Anti-slop UI polish skill.\n---\n# Unslop\n"
    );

    try {
      const glass = await decideHarness([], {
        demand: "add refracting liquid glass buttons with handwriting animation and spectral pigment gradient",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      const names = glass.recommendedCraftStack.map((c) => c.id);
      assert.ok(names.includes("liquid-glass"));
      assert.ok(names.includes("tegaki"));
      assert.ok(names.includes("spectral-js"));

      const worlds = await decideHarness([], {
        demand: "build a 3d volumetric cloud sky scene with GLSL shaders and pixel art sprites",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      const wNames = worlds.recommendedCraftStack.map((c) => c.id);
      assert.ok(wNames.includes("cloud-lab"));
      assert.ok(wNames.includes("glsl-studies"));
      assert.ok(wNames.includes("pixelcore"));

      const backend = await decideHarness([], {
        demand: "fix python keyerror in postgres migration script",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.equal(backend.recommendedCraftStack.length, 0);

      const gcpCloud = await decideHarness([], {
        demand: "deploy cloud infrastructure and kubernetes cluster on GCP",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(!gcpCloud.recommendedCraftStack.some((c) => c.id === "cloud-lab"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("enforces craft-pillar diversity and hairline/dimensional mutexes while verifying craft catalog", async () => {
    const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const skillsRoot = path.resolve(skillDir, "..");
    const catalog = JSON.parse(
      fs.readFileSync(
        path.join(skillDir, "data", "craft-catalog.json"),
        "utf8"
      )
    );
    assert.equal(catalog.items.length, 23);
    const hasSiblingCatalog = fs.existsSync(path.join(skillsRoot, "unslop", "SKILL.md"));
    for (const item of catalog.items) {
      assert.equal(item.kind, "skill", `${item.id} must be kind 'skill'`);
      assert.ok(Array.isArray(item.skillNames) && item.skillNames.length >= 1, `${item.id} missing skillNames`);
      if (hasSiblingCatalog) {
        for (const sn of item.skillNames) {
          assert.ok(fs.existsSync(path.join(skillsRoot, sn, "SKILL.md")), `Missing SKILL.md for ${sn}`);
          assert.ok(fs.existsSync(path.join(skillsRoot, sn, ".provenance.json")), `Missing .provenance.json for ${sn}`);
        }
      }
    }

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v5-pillar-div-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ dependencies: { react: "19.0.0" } }));

    const addSkill = (name, desc) => {
      const d = path.join(home, ".gemini", "config", "skills", name);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\n# ${name}\n`);
    };

    addSkill("unslop", "Use when polishing vibecoded website UI design to remove generic slop.");
    addSkill("impeccable", "Use when auditing website typography, UI hierarchy, and visual design.");
    addSkill("frontend-design-direction", "Use when setting frontend UI design direction for a website.");
    addSkill("shadcn", "Use when building accessible React UI components for a website.");
    addSkill("gsap", "Use when adding smooth ScrollTrigger motion animation to a website.");
    addSkill("hairline-adopt", "Use when adopting pointer-responsive isometric hairline illustrations.");
    addSkill("hairline-create", "Use when creating new pointer-responsive isometric hairline animations.");

    try {
      const res = await decideHarness([], {
        demand: "make my react website look super cool with accessible UI components and smooth animations",
        cwd: repo,
        homeDir: home,
        model: "claude-sonnet-4",
        remote: false,
      });
      const coreNames = res.core.map((c) => c.name);
      assert.equal(res.core.length, 3);
      assert.ok(coreNames.includes("shadcn"), `Expected shadcn in balanced Core, got: ${coreNames.join(", ")}`);
      assert.ok(coreNames.includes("gsap"), `Expected gsap in balanced Core, got: ${coreNames.join(", ")}`);
      const tasteCount = coreNames.filter((n) => ["unslop", "impeccable", "frontend-design-direction"].includes(n)).length;
      assert.ok(tasteCount <= 1, `Expected <=1 Taste skill before filling UI+Motion in 3-slot Core, got: ${coreNames.join(", ")}`);

      const hairlineRes = await decideHarness([], {
        demand: "create an isometric pointer-responsive hairline illustration",
        cwd: repo,
        homeDir: home,
        model: "deepseek-r1",
        remote: false,
      });
      const hairlineSelected = hairlineRes.core.filter((c) => c.name.startsWith("hairline-"));
      assert.equal(hairlineSelected.length, 1, "hairline-adopt and hairline-create must share a mutex slot");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("routes aesthetic CBSE and school project prompts to the Projects pillar without polluting backend/ML tasks", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v5-projects-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });

    const vocab = buildVocabulary([
      { name: "vite-patterns", nameTokens: ["vite", "patterns"] },
      { name: "nextjs-on-cloudflare", nameTokens: ["nextjs", "on", "cloudflare"] },
      { name: "code-review", nameTokens: ["code", "review"] },
    ]);
    const typoRes = correctTokenTypos(
      ["cbse", "ncert", "icse", "viva", "investigatory", "scrapbook", "placard", "mindmap"],
      vocab
    );
    assert.deepEqual(typoRes.corrections, []);

    const addSkill = (name, desc) => {
      const d = path.join(home, ".gemini", "config", "skills", name);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\n# ${name}\n`);
    };
    addSkill("cbse-project-file", "Use when creating aesthetic print-ready CBSE, NCERT, and school project files.");
    addSkill("school-project-slides", "Use when building aesthetic school and CBSE presentation slides and PPT decks with viva notes.");
    addSkill("poster-chart-maker", "Use when designing aesthetic school posters, chart paper layouts, mind maps, and exhibition boards.");
    addSkill("project-model-blueprint", "Use when planning working school project models, display placards, and viva Q&A cards.");

    try {
      const fileRes = await decideHarness([], {
        demand: "make an aesthetic CBSE class 12 physics investigatory project file with cover page and bibliography",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.equal(fileRes.demandAnalysis.intentMode, "PROACTIVE_CRAFT_ELEVATION");
      assert.ok(fileRes.core.some((c) => c.name === "cbse-project-file"));
      assert.ok(fileRes.recommendedCraftStack.some((c) => c.id === "cbse-project-file"));

      const slidesRes = await decideHarness([], {
        demand: "create aesthetic school project slides PPT on climate change for viva",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(slidesRes.recommendedCraftStack.some((c) => c.id === "school-project-slides"));

      const posterRes = await decideHarness([], {
        demand: "design an eye-catching science exhibition poster and chart paper mind map",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(posterRes.recommendedCraftStack.some((c) => c.id === "poster-chart-maker"));

      const modelRes = await decideHarness([], {
        demand: "plan a working model for science fair with placard and viva questions",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(modelRes.recommendedCraftStack.some((c) => c.id === "project-model-blueprint"));

      const mlRes = await decideHarness([], {
        demand: "train a pytorch model and generate an API test report for my software project",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.equal(mlRes.recommendedCraftStack.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("verifies Vercel skills, Phase-3 ui-audit placement, and React/ViewTransition routing without vercel platform penalties", async () => {
    const skillsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
    const hasVercelSiblings = fs.existsSync(path.join(skillsRoot, "web-design-guidelines", "SKILL.md"));
    if (hasVercelSiblings) {
      for (const s of ["composition-patterns", "react-view-transitions", "web-design-guidelines"]) {
        assert.ok(fs.existsSync(path.join(skillsRoot, s, "SKILL.md")), `Missing SKILL.md for ${s}`);
        assert.ok(fs.existsSync(path.join(skillsRoot, s, ".provenance.json")), `Missing .provenance.json for ${s}`);
      }
      assert.ok(fs.existsSync(path.join(skillsRoot, "web-design-guidelines", "references", "command.md")));
      assert.ok(fs.existsSync(path.join(skillsRoot, "react-view-transitions", "references", "css-recipes.md")));
      assert.ok(fs.existsSync(path.join(skillsRoot, "composition-patterns", "rules", "architecture-compound-components.md")));
    }

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v5-vercel-3-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ dependencies: { react: "19.0.0" } }));

    const fallbackFixtures = {
      "composition-patterns": "---\nname: composition-patterns\ndescription: Use when refactoring React compound components, Context, and clean composition APIs.\n---\n# Composition Patterns\n- Prefer children over render props.\n",
      "react-view-transitions": "---\nname: react-view-transitions\ndescription: Use when implementing smooth React ViewTransition shared-element route animations.\n---\n# React View Transitions\n- Use startTransition with view transitions.\n",
      "web-design-guidelines": "---\nname: web-design-guidelines\ndescription: Use ONLY when reviewing or auditing existing React UI for dark mode, touch-action, hydration mismatch, and accessibility compliance. Do NOT use to build from scratch.\n---\n# Web Design Guidelines\n- Audit interactive UI controls.\n",
    };

    for (const s of ["composition-patterns", "react-view-transitions", "web-design-guidelines"]) {
      const dest = path.join(home, ".gemini", "config", "skills", s);
      fs.mkdirSync(dest, { recursive: true });
      if (hasVercelSiblings) {
        fs.copyFileSync(path.join(skillsRoot, s, "SKILL.md"), path.join(dest, "SKILL.md"));
      } else {
        fs.writeFileSync(path.join(dest, "SKILL.md"), fallbackFixtures[s]);
      }
    }

    const buildOnlySkillDir = path.join(home, ".gemini", "config", "skills", "unslop");
    fs.mkdirSync(buildOnlySkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(buildOnlySkillDir, "SKILL.md"),
      "---\nname: unslop\ndescription: Use when building aesthetic React UI from scratch.\n---\n# unslop\n"
    );

    try {
      const reviewRes = await decideHarness([], {
        demand: "review my React UI for dark mode select controls, touch-action, hydration mismatch, and accessibility compliance",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      const reviewWdg = reviewRes.core.find((c) => c.name === "web-design-guidelines");
      assert.ok(reviewWdg, `Expected web-design-guidelines in Core for UI review, got: ${reviewRes.core.map((c) => c.name).join(", ")}`);
      assert.equal(reviewWdg.slot, "ui-audit");
      assert.equal(reviewWdg.phase, 3);

      const buildRes = await decideHarness([], {
        demand: "build a brand new React dashboard from scratch",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      assert.ok(!buildRes.core.some((c) => c.name === "web-design-guidelines"), "web-design-guidelines must not crowd out greenfield build prompts");

      const vtRes = await decideHarness([], {
        demand: "implement smooth React ViewTransition shared-element route animations",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      const vtPick = vtRes.core.find((c) => c.name === "react-view-transitions");
      assert.ok(vtPick, `Expected react-view-transitions in Core, got: ${vtRes.core.map((c) => c.name).join(", ")}`);
      assert.equal(vtPick.slot, "view-transitions");

      const compRes = await decideHarness([], {
        demand: "refactor React modal with compound components and Context instead of boolean props",
        cwd: repo,
        homeDir: home,
        remote: false,
      });
      const compPick = compRes.core.find((c) => c.name === "composition-patterns");
      assert.ok(compPick, `Expected composition-patterns in Core, got: ${compRes.core.map((c) => c.name).join(", ")}`);
      assert.equal(compPick.slot, "react-composition");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
