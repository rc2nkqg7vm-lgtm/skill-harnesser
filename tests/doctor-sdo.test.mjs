import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { runDoctorCheck } from "../scripts/doctor.mjs";
import { getNeuralAdvisory } from "../scripts/routing-test-kit.mjs";
import { auditSkillQuality } from "../scripts/skill-audit.mjs";

const SKILL_PATHS = [
  "SKILL.md",
  "skills/destructive-gate/SKILL.md",
  "skills/constraint-keeper/SKILL.md",
  "skills/clean-git/SKILL.md",
  "skills/skill-audit/SKILL.md",
  "skills/routing-test-kit/SKILL.md",
  "skills/craft-mastery/SKILL.md",
  "skills/media-pipeline/SKILL.md",
  "skills/workstream-planner/SKILL.md",
  "skills/self-training/SKILL.md",
];

describe("V8 complete modular packaging, SDO compliance, and fail-closed invariants", () => {
  it("passes --doctor readiness with zero npm dependencies and preserves read-only neural advisory", () => {
    const report = runDoctorCheck();
    assert.equal(report.ready, true, `Doctor failed: ${JSON.stringify(report)}`);
    const adv = getNeuralAdvisory("make my website look super modern with React animations");
    assert.ok(adv.intentLabel && adv.gearLabel);
    const triv = getNeuralAdvisory("fix the typo in the button label");
    assert.equal(triv.bypassedTrivial, true);
  });

  it("ensures all 10 modular SKILL.md files score 100/100 SDO under 300 words with safe --demand-file/--command-file inputs", () => {
    for (const rel of SKILL_PATHS) {
      const content = fs.readFileSync(path.resolve(rel), "utf8");
      const audit = auditSkillQuality(content);
      assert.equal(audit.score, 100, `Expected 100/100 SDO for ${rel}, got ${audit.score}: ${audit.issues.join("; ")}`);
      assert.ok(audit.wordCount <= 300, `Expected concise ${rel} <= 300 words, got ${audit.wordCount}`);
      assert.equal(/--demand\s+["'`]|--yes\b|--promote\b|--trust-project-skills\b/.test(content), false, `${rel} must not cite banned shell/self-approval flags`);
    }
  });
});
