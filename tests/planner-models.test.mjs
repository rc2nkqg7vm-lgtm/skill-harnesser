import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  compileModelPromptAdapter,
  detectHostRuntime,
  inferModelProfile,
} from "../scripts/model-profiles.mjs";
import {
  buildWorkstreamBlueprint,
  compileSubagentDispatchPlan,
  formatWorkstreamReport,
} from "../scripts/workstream-planner.mjs";

describe("workstream-planner, topological subagent waves & model-profiles TDD", () => {
  it("schedules dependent subagent streams strictly after prerequisites (ws-databaseMigrations before ws-backendApi)", () => {
    const blueprint = buildWorkstreamBlueprint({
      demandText: "migrate postgres database schema, build REST backend API endpoints, and update React UI dashboard",
      skills: [
        { name: "postgres-patterns", description: "PostgreSQL migrations and schema safety.", path: "postgres/SKILL.md" },
        { name: "backend-patterns", description: "REST backend API validation.", path: "backend/SKILL.md" },
        { name: "react-patterns", description: "React dashboard components.", path: "react/SKILL.md" },
      ],
    });
    const plan = compileSubagentDispatchPlan({
      workstreamBlueprint: blueprint,
      modelProfile: inferModelProfile("claude-opus-4-6"),
    });
    assert.equal(plan.enabled, true);
    const waveOf = (id) => plan.dispatchWaves.findIndex((w) => w.includes(id));
    assert.ok(waveOf("ws-databaseMigrations") >= 0, "Expected ws-databaseMigrations wave");
    assert.ok(waveOf("ws-backendApi") > waveOf("ws-databaseMigrations"), `Expected backendApi after databaseMigrations: ${JSON.stringify(plan.dispatchWaves)}`);
  });

  it("adapts prompts across Claude, o4-mini, Gemini, DeepSeek-R1 & ignores bare GEMINI_API_KEY host hijack", () => {
    const claude = compileModelPromptAdapter(inferModelProfile("claude-sonnet-4-6"), {
      goal: "Add rate limiting",
      contextItems: ["Express API"],
      positiveRecipe: ["Add token bucket"],
      hardGates: ["Verify tests"],
    });
    assert.equal(claude.family, "anthropic-claude");
    assert.ok(claude.compiledPrompt.includes("<task>"));

    const o4 = inferModelProfile("o4-mini");
    assert.equal(o4.profile, "reasoning");
    assert.equal(o4.modelFamily, "openai-reasoning");

    const r1 = compileModelPromptAdapter(inferModelProfile("deepseek-r1"), { goal: "Fix lock" });
    assert.equal(r1.family, "deepseek-r1");
    assert.equal(/step-by-step/i.test(r1.compiledPrompt), false);

    // B12: Bare GEMINI_API_KEY without GEMINI_CLI MUST NOT misidentify host as gemini-cli
    const detected = detectHostRuntime({ GEMINI_API_KEY: "AIzaFakeKey123", CLAUDECODE: "1" }, process.cwd());
    assert.equal(detected.host, "claude-code");
    const genericWithKey = detectHostRuntime({ GEMINI_API_KEY: "AIzaFakeKey123" }, process.cwd());
    assert.equal(genericWithKey.host, "cli");

    // B13: Printable summary includes both compiledPrompt excerpt and detected repo smells
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wp-smell-"));
    try {
      fs.writeFileSync(path.join(tmp, "bad.js"), 'const s = "NEXT_PUBLIC_STRIPE_SECRET_KEY=sk_live_abc123";\n');
      const report = formatWorkstreamReport({
        cwd: tmp,
        demandText: "build React API and DB migration",
        modelProfile: inferModelProfile("claude-sonnet-4-6"),
        compiledAdapter: claude,
      });
      assert.ok(report.includes("<task>"), "Compiled model prompt should appear in printed report");
      assert.ok(/CLIENT_SECRET_ENV|secret/i.test(report), "Repo smells should appear in printed report");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
