import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { fileURLToPath } from "node:url";

import { auditSkillQuality } from "../scripts/fetch-remote-skill.mjs";
import { compileModelPromptAdapter, detectModelFamily, inferModelProfile } from "../scripts/model-profiles.mjs";
import { compileSubagentDispatchPlan, REQUIRED_SUBAGENT_RETURN_CONTRACT } from "../scripts/subagent-orchestrator.mjs";
import { completeCheckpointWave, resolveCheckpointPath, saveCheckpoint } from "../scripts/workstream-planner.mjs";

describe("V6 official model prompt compiler, subagent orchestrator, & user-isolated checkpoints", () => {
  it("compiles distinct prompt adapters tailored to Claude, o3, Gemini, DeepSeek-R1, GPT, and compact models", () => {
    const claude = compileModelPromptAdapter(inferModelProfile("claude-sonnet-4"), {
      goal: "Build auth",
      contextItems: ["React 19"],
      positiveRecipe: ["Step A"],
      hardGates: ["No client secret"],
    });
    assert.equal(claude.family, "anthropic-claude");
    assert.ok(claude.compiledPrompt.includes("<context>") && claude.compiledPrompt.includes("<task>"));

    const o3 = compileModelPromptAdapter(inferModelProfile("o3"), {
      goal: "Optimize query",
      positiveRecipe: ["Measure latency"],
    });
    assert.equal(o3.family, "openai-reasoning");
    assert.ok(!/think step-by-step/i.test(o3.compiledPrompt));

    const r1 = compileModelPromptAdapter(inferModelProfile("deepseek-r1"), {
      goal: "Refactor billing",
      hardGates: ["Keep Stripe webhooks idempotent"],
    });
    assert.equal(r1.family, "deepseek-r1");
    assert.ok(r1.compiledPrompt.includes("User-Turn Locked"));
    assert.ok(!/think step-by-step/i.test(r1.compiledPrompt));

    const gem = compileModelPromptAdapter(inferModelProfile("gemini-2.5-pro"), { goal: "Render AV reel" });
    assert.equal(gem.family, "google-gemini");
    assert.ok(gem.compiledPrompt.includes("Based on the context above"));

    const compact = compileModelPromptAdapter(inferModelProfile("qwen2.5-7b"), {
      goal: "Fix typo",
      positiveRecipe: ["1", "2", "3", "4"],
    });
    assert.equal(compact.family, "open-compact");
    assert.equal(detectModelFamily("gpt-4o", "balanced"), "openai-gpt");

    const o4mini = inferModelProfile("o4-mini");
    assert.equal(o4mini.profile, "reasoning");
    assert.equal(o4mini.modelFamily, "openai-reasoning");
    assert.equal(o4mini.useSubagents, true);

    const dsChat = inferModelProfile("deepseek-chat");
    assert.equal(dsChat.modelFamily, "openai-gpt");
  });

  it("compiles isolated subagent dispatch packets with writeGlobs, doNotTouch, flash QA, and REQUIRED return template", () => {
    const wb = {
      waves: [
        { id: "wave-0" },
        {
          id: "wave-1",
          workstreams: [
            {
              id: "ws-backendApi",
              cluster: "backendApi",
              title: "Backend APIs",
              dependsOn: ["wave-0"],
              parallelizable: true,
              leadSkill: { name: "backend-patterns", path: "/s/backend" },
              rule: { name: "ts-sec", path: "/r/ts-sec" },
              scopeContract: "Own services/api",
            },
            {
              id: "ws-frontendUi",
              cluster: "frontendUi",
              title: "Frontend UI",
              dependsOn: ["wave-0"],
              parallelizable: true,
              leadSkill: { name: "shadcn", path: "/s/shadcn" },
              scopeContract: "Own apps/web",
            },
          ],
        },
        { id: "wave-2" },
      ],
    };

    const plan = compileSubagentDispatchPlan({
      workstreamBlueprint: wb,
      modelProfile: inferModelProfile("claude-opus"),
      hostRuntime: { hasSubagents: true },
      protectedInvariants: ["billing"],
    });
    assert.equal(plan.enabled, true);
    assert.equal(plan.maxConcurrent, 4);
    assert.deepEqual(plan.dispatchWaves, [["ws-backendApi", "ws-frontendUi"]]);
    assert.equal(plan.packets.length, 2);
    assert.deepEqual(plan.packets[0].writeGlobs, ["services/api/**"]);
    assert.ok(plan.packets[0].brief.includes(REQUIRED_SUBAGENT_RETURN_CONTRACT));
    assert.ok(plan.packets[0].doNotTouch.some((d) => /billing/i.test(d)));
    assert.equal(plan.packets[1].visualQaAgent.type, "browser");
    assert.equal(plan.packets[1].visualQaAgent.model, "flash");

    const disabled = compileSubagentDispatchPlan({
      workstreamBlueprint: wb,
      modelProfile: inferModelProfile("gpt-4o-mini"),
      hostRuntime: { hasSubagents: true },
    });
    assert.equal(disabled.enabled, false);
    assert.equal(disabled.packets.length, 0);
  });

  it("isolates checkpoints by userId and triggers recovery status when a wave fails", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v6-cp-user-"));
    try {
      const cpAlice = resolveCheckpointPath(tmp, "/repo/app", "", "alice");
      const cpBob = resolveCheckpointPath(tmp, "/repo/app", "", "bob");
      assert.notEqual(cpAlice, cpBob);

      const wb = {
        complexity: { complexityScore: 8 },
        waves: [
          { id: "wave-0", title: "Arch" },
          { id: "wave-1", title: "Build", workstreams: [{ id: "ws-api", title: "API" }] },
          { id: "wave-2", title: "Verify" },
        ],
      };
      saveCheckpoint(cpAlice, wb, "build saas", "/repo/app");
      const failed = completeCheckpointWave(cpAlice, "ws-api", "failed");
      assert.equal(failed.recoveryRequired, true);
      assert.equal(failed.waves[1].workstreams[0].status, "failed");
      assert.equal(fs.existsSync(cpBob), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("verifies skill-harnesser SKILL.md passes V6 SDO & portability lint at 100/100 under 450 words", () => {
    const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const skillMdPath = path.join(skillDir, "SKILL.md");
    const content = fs.readFileSync(skillMdPath, "utf8");
    const q = auditSkillQuality(content);
    assert.equal(q.score, 100, `Expected 100/100 quality, got issues: ${q.issues.join("; ")}`);
    assert.deepEqual(q.issues, []);
    assert.ok(q.wordCount < 450, `Expected <450 words in SKILL.md, got ${q.wordCount}`);
  });
});
