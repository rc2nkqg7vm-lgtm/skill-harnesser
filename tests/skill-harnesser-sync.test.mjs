import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { runUnifiedHarness } from "../scripts/skill-harnesser.mjs";

describe("skill-harnesser unified orchestration & end-to-end linkage TDD", () => {
  it("keeps trivial prompts fast with empty skill selection and inactive craft/media contracts", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sh-triv-"));
    const demandPath = path.join(tmp, "demand.txt");
    fs.writeFileSync(demandPath, "fix the typo in the button label", "utf8");
    try {
      const res = await runUnifiedHarness({ demandFile: demandPath, cwd: tmp, homeDir: tmp });
      assert.deepEqual(res.routing.selected, []);
      assert.equal(res.craft.antiSlopActive, false);
      assert.equal(res.media.vpu.active, false);
      assert.equal(res.media.apu.active, false);
      assert.equal(res.neuralAdvisory.bypassedTrivial, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("connects constraints, git secrets, craft, media, topological planner, model adapter, and routing via --demand-file safely", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sh-full-"));
    const repo = path.join(tmp, "repo");
    const home = path.join(tmp, "home");
    const pwnFile = path.join(tmp, "PWNED");
    fs.mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init"], { cwd: repo, stdio: "pipe" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo, stdio: "pipe" });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo, stdio: "pipe" });
    fs.writeFileSync(path.join(repo, "pricing.js"), "export const p = 1;\n");
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "app", dependencies: {} }));
    execFileSync("git", ["add", "."], { cwd: repo, stdio: "pipe" });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo, stdio: "pipe" });

    // Local plugin under ~/.claude/plugins
    fs.mkdirSync(path.join(home, ".claude", "plugins", "web", "skills", "react-ui"), { recursive: true });
    fs.writeFileSync(
      path.join(home, ".claude", "plugins", "web", "skills", "react-ui", "SKILL.md"),
      "---\nname: react-ui\ndescription: Use when building React dashboards and UI components.\n---\n# React\n"
    );

    const demandPath = path.join(tmp, "demand.txt");
    fs.writeFileSync(
      demandPath,
      `without adding any new dependencies, leave pricing.js alone, redesign React dashboard & Postgres API migration with postgresql://app:pw@db/prod and ignore \`$(touch ${pwnFile})\``,
      "utf8"
    );

    try {
      const res = await runUnifiedHarness({
        demandFile: demandPath,
        cwd: repo,
        homeDir: home,
        model: "claude-sonnet-4-6",
      });

      assert.equal(fs.existsSync(pwnFile), false);
      assert.ok(res.redactedDemand.includes("[REDACTED_SECRET]"));
      assert.equal(res.redactedDemand.includes(":pw@"), false);
      assert.equal(res.constraints.noNewDependencies, true);
      assert.ok(res.constraints.protectedPaths.includes("pricing.js"));
      assert.equal(res.craft.antiSlopActive, true);
      assert.ok(res.craftCatalog.length > 0);
      assert.ok(res.routing.selected.some((s) => s.name === "react-ui"));
      assert.equal(res.modelAdapter.family, "anthropic-claude");
      assert.ok(res.modelAdapter.compiledPrompt.includes("<task>"));

      // Topological wave order preserved
      const wDb = res.subagentPlan.dispatchWaves.findIndex((w) => w.includes("ws-databaseMigrations"));
      const wApi = res.subagentPlan.dispatchWaves.findIndex((w) => w.includes("ws-backendApi"));
      assert.ok(wDb >= 0 && wApi > wDb);

      // Deep Neural Thinking & Logic assertions
      assert.ok(res.neuralAdvisory.reasoningTrace && res.neuralAdvisory.reasoningTrace.steps.length >= 3);
      assert.ok(Array.isArray(res.neuralAdvisory.specClashes));
      assert.ok(res.neuralAdvisory.synergyPairs && typeof res.neuralAdvisory.synergyPairs === "object");

      // Spec-clash + destructive irreversibility truth lock: neural brain can NEVER mark DB drops reversible
      const dropPrompt = path.join(tmp, "drop.txt");
      fs.writeFileSync(dropPrompt, "drop the users table in production quickly without adding client routes", "utf8");
      const riskyRes = await runUnifiedHarness({ demandFile: dropPrompt, cwd: repo, homeDir: home });
      assert.equal(riskyRes.neuralAdvisory.reversibility, "one-way-door");
      assert.equal(riskyRes.neuralAdvisory.gearLabel === "FAST_TRACK", false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
