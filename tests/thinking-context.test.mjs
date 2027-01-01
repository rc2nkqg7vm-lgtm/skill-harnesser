import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  analyzeVibeRepoForensics,
  classifyCognitivePattern,
  extractProtectedInvariants,
  probeLocalBinaries,
  runThinkingEngine,
  simulateSpecClashes,
  triageStackTraceAndVibe,
} from "../scripts/thinking-engine.mjs";
import { sliceSkillContext } from "../scripts/context-slicer.mjs";

describe("V6 thinking-engine & context-slicer", () => {
  it("extracts protected negation invariants without letting Stripe trigger feature build", () => {
    const res = extractProtectedInvariants("refactor auth session flow without breaking Stripe billing or checkout");
    assert.ok(res.protectedTerms.some((t) => /stripe|billing|checkout/i.test(t)));
    assert.ok(!/\bstripe\b/i.test(res.strippedPositiveText));
    assert.ok(res.regressionGuards.length >= 1);

    const unpunctuated = extractProtectedInvariants("without breaking billing and auth refactor the login navbar");
    assert.deepEqual(unpunctuated.protectedTerms, ["billing", "auth"]);
    assert.equal(unpunctuated.strippedPositiveText, "refactor the login navbar");

    const shortAcronyms = extractProtectedInvariants("don't break DB or UI when migrating");
    assert.ok(shortAcronyms.protectedTerms.includes("db"));
    assert.ok(shortAcronyms.protectedTerms.includes("ui"));

    const naturalPhrasing = extractProtectedInvariants("leave billing alone and keep auth intact while styling navbar");
    assert.ok(naturalPhrasing.protectedTerms.includes("billing"));
    assert.ok(naturalPhrasing.protectedTerms.includes("auth"));
  });

  it("triages pasted stack traces and panic loops with scopeLock and reference-vibe expansion", () => {
    const trace = triageStackTraceAndVibe(
      "same error again fix it wtf:\nHydration failed because the server rendered HTML didn't match client\nCORS policy blocked fetch at api.example.com"
    );
    assert.equal(trace.hasStackTrace, true);
    assert.equal(trace.isPanicLoop, true);
    assert.equal(trace.scopeLock, true);
    assert.ok(trace.errorClasses.includes("hydration"));
    assert.ok(trace.errorClasses.includes("cors"));

    const vibe = triageStackTraceAndVibe("make a SaaS like Linear with Apple liquid glass and Stripe payments");
    assert.ok(vibe.vibeReferences.includes("linear"));
    assert.ok(vibe.vibeReferences.includes("stripe"));
    assert.ok(vibe.expandedFacets.includes("dark-surface-hierarchy"));
    assert.ok(vibe.expandedFacets.includes("idempotent-webhooks"));
    assert.ok(vibe.vibePolishDefaults.includes("loading-empty-error-states"));
  });

  it("selects cognitive pattern, reversibility door, and counterfactual spec clashes", () => {
    const cog = classifyCognitivePattern({
      demandText: "drop legacy users column and migrate auth tokens to JWT",
      demandAnalysis: { intentMode: "DIRECT_EXECUTE", clarity: "CLEAR" },
      complexity: { isComplexProject: false, activeClusters: ["databaseMigrations", "authSecurity"] },
      vibeTriage: { hasStackTrace: false },
      invariants: { protectedTerms: [] },
    });
    assert.equal(cog.pattern, "INVERT_PREMORTEM");
    assert.equal(cog.reversibility, "one-way-door");
    assert.ok(cog.thinkingEffort === "high" || cog.thinkingEffort === "max");
    assert.ok(cog.secondOrderConsequences.length >= 2);

    const clashes = simulateSpecClashes({
      workspaceSignals: { detectedTags: ["nextjs", "cloudflare"] },
      selectedSkills: [{ name: "gsap" }, { name: "prisma-patterns" }],
      demandText: "use gsap scrolltrigger in Next.js app router with prisma edge worker",
    });
    assert.ok(clashes.some((c) => /use client/i.test(c.resolution)));
    assert.ok(clashes.some((c) => /edge|hyperdrive|tcp/i.test(c.resolution)));
  });

  it("detects vibe-coded repo smells via analyzeVibeRepoForensics and slices multi-file packs", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v6-think-"));
    try {
      const srcDir = path.join(tmp, "src");
      const rulesDir = path.join(tmp, "skill", "rules");
      fs.mkdirSync(srcDir, { recursive: true });
      fs.mkdirSync(rulesDir, { recursive: true });

      const bigLines = new Array(460).fill("const x = 1;").join("\n");
      fs.writeFileSync(path.join(srcDir, "GodDashboard.tsx"), `const key = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;\n${bigLines}`);
      fs.writeFileSync(path.join(tmp, ".env"), "STRIPE_SECRET=sk_live_123\n");

      const forensics = analyzeVibeRepoForensics(tmp);
      assert.ok(forensics.smells.some((s) => s.code === "GOD_FILE"));
      assert.ok(forensics.smells.some((s) => s.code === "CLIENT_SECRET_ENV"));
      assert.ok(forensics.smells.some((s) => s.code === "MISSING_ENV_EXAMPLE"));

      fs.writeFileSync(path.join(rulesDir, "architecture-compound-components.md"), "# Compound Components\nUse Context over boolean props.\n");
      fs.writeFileSync(path.join(rulesDir, "react19-no-forwardref.md"), "# React 19 Ref Prop\nPass ref as a regular prop.\n");
      fs.writeFileSync(path.join(rulesDir, "state-lift-state.md"), "# Lift State\nKeep shared state lifted.\n");

      const sliced = sliceSkillContext(path.join(tmp, "skill", "SKILL.md"), "refactor compound components with Context", 2);
      assert.equal(sliced.totalSubFiles, 3);
      assert.equal(sliced.topFiles.length, 2);
      assert.ok(sliced.topFiles[0].relPath.includes("compound-components"));

      const bins = probeLocalBinaries(["node", "definitely-nonexistent-binary-xyz-999"]);
      assert.equal(bins.node.available, true);
      assert.equal(bins["definitely-nonexistent-binary-xyz-999"].available, false);

      const full = runThinkingEngine({
        demandText: "refactor dashboard without breaking billing",
        cwd: tmp,
        workspaceSignals: { detectedTags: ["react"] },
        demandAnalysis: { intentMode: "DIRECT_EXECUTE", clarity: "CLEAR" },
        selectedSkills: [{ name: "gsap" }],
        complexity: { isComplexProject: false, activeClusters: [] },
        deepForensics: true,
      });
      assert.ok(full.invariants.protectedTerms.includes("billing"));
      assert.ok(full.forensics.smells.length >= 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
