import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { runDoctorCheck } from "../scripts/doctor.mjs";
import { auditSkillQuality } from "../scripts/skill-audit.mjs";

const SKILL_PATHS = [
  "SKILL.md",
  "skills/destructive-gate/SKILL.md",
  "skills/constraint-keeper/SKILL.md",
  "skills/clean-git/SKILL.md",
  "skills/skill-audit/SKILL.md",
  "skills/routing-test-kit/SKILL.md",
];

describe("V8 modular packaging, SDO compliance, and fail-closed invariants", () => {
  it("passes --doctor readiness with zero npm dependencies and zero stale V7 artifacts", () => {
    const report = runDoctorCheck();
    assert.equal(report.ready, true, `Doctor failed: ${JSON.stringify(report)}`);
    assert.equal(fs.existsSync(path.resolve("data/brain-weights.json")), false);
    assert.equal(fs.existsSync(path.resolve("scripts/neural-brain.mjs")), false);
  });

  it("ensures every modular SKILL.md scores 100/100 SDO under 300 words with safe --demand-file/--command-file inputs", () => {
    for (const rel of SKILL_PATHS) {
      const content = fs.readFileSync(path.resolve(rel), "utf8");
      const audit = auditSkillQuality(content);
      assert.equal(audit.score, 100, `Expected 100/100 SDO for ${rel}, got ${audit.score}: ${audit.issues.join("; ")}`);
      assert.ok(audit.wordCount <= 300, `Expected concise ${rel} <= 300 words, got ${audit.wordCount}`);
      assert.equal(/--demand\s+["'`]|--yes\b|--promote\b|--trust-project-skills\b/.test(content), false, `${rel} must not cite banned shell/self-approval flags`);
    }
  });
});
