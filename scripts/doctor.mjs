#!/usr/bin/env node
/**
 * Repository Health & SDO Packaging Doctor (`npm run doctor`).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cleanGitAudit } from "./clean-git.mjs";
import { auditSkillQuality } from "./skill-audit.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function runDoctorCheck() {
  const checks = [];
  const pkgPath = path.join(ROOT_DIR, "package.json");
  let version = "7.1.20127";
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    version = pkg.version || version;
    const depCount = Object.keys(pkg.dependencies || {}).length;
    checks.push({ check: "package.json", ok: depCount === 0, version, depCount });
  } catch (e) {
    checks.push({ check: "package.json", ok: false, error: e.message });
  }

  const requiredFiles = [
    ".gitignore",
    ".gitattributes",
    "LICENSE",
    "README.md",
    "SECURITY.md",
    ".github/dependabot.yml",
    ".github/workflows/ci.yml",
    ".github/workflows/codeql.yml",
    "data/brain-weights.json",
    "data/craft-catalog.json",
    "references/craft-catalog.md",
    "references/model-prompt-guides.md",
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
    "scripts/skill-harnesser.mjs",
    "scripts/destructive-gate.mjs",
    "scripts/constraint-keeper.mjs",
    "scripts/clean-git.mjs",
    "scripts/skill-audit.mjs",
    "scripts/routing-test-kit.mjs",
    "scripts/self-trainer.mjs",
    "scripts/craft-mastery.mjs",
    "scripts/media-pipeline.mjs",
    "scripts/workstream-planner.mjs",
    "scripts/model-profiles.mjs",
    "scripts/neural-brain.mjs",
    "scripts/run-tests.mjs",
    "scripts/bench.mjs",
    "scripts/doctor.mjs",
  ];
  const missingFiles = requiredFiles.filter((rel) => !fs.existsSync(path.join(ROOT_DIR, rel)));
  checks.push({ check: "linked-assets", ok: missingFiles.length === 0, total: requiredFiles.length, missingFiles });

  const skillFiles = [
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
  const sdoResults = skillFiles.map((rel) => {
    const full = path.join(ROOT_DIR, rel);
    if (!fs.existsSync(full)) return { file: rel, ok: false, score: 0, issues: ["Missing file"] };
    const audit = auditSkillQuality(fs.readFileSync(full, "utf8"));
    return { file: rel, ok: audit.score === 100 && audit.wordCount <= 500, score: audit.score, words: audit.wordCount, issues: audit.issues };
  });
  checks.push({ check: "sdo-skill-quality", ok: sdoResults.every((r) => r.ok), results: sdoResults });

  try {
    const gitState = cleanGitAudit(ROOT_DIR);
    checks.push({ check: "git-clean-hygiene", ok: gitState.clean, leaks: gitState.leaks });
  } catch (e) {
    checks.push({ check: "git-clean-hygiene", ok: false, error: e.message });
  }

  return {
    version,
    ready: checks.every((c) => c.ok),
    checks,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const report = runDoctorCheck();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`skill-harnesser v${report.version} Doctor: ${report.ready ? "READY" : "NOT_READY"}`);
    for (const c of report.checks) {
      console.log(`- [${c.ok ? "OK" : "FAIL"}] ${c.check}`);
    }
  }
  process.exit(report.ready ? 0 : 1);
}
