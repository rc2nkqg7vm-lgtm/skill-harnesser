#!/usr/bin/env node
/**
 * Standalone Performance Benchmark (`npm run bench`):
 * Separated cleanly from `npm test` so deterministic correctness tests
 * do not flake on 1-core CI sandboxes.
 */

import { performance } from "node:perf_hooks";
import { scanTextForSecrets } from "./clean-git.mjs";
import { evaluateCommandSafety } from "./destructive-gate.mjs";
import { matchSkillsDeterministic } from "./routing-test-kit.mjs";

const skills = Array.from({ length: 500 }, (_, i) => ({
  name: `skill-${i}`,
  description: `Use when working with typescript backend postgres queue service #${i}.`,
  path: `skills/skill-${i}/SKILL.md`,
}));

for (let w = 0; w < 5; w += 1) {
  matchSkillsDeterministic("optimize slow postgres backend query", skills);
  evaluateCommandSafety("git status");
  scanTextForSecrets('+const db = "postgresql://u:pw@host:5432/app";');
}

const samples = [];
for (let i = 0; i < 20; i += 1) {
  const t0 = performance.now();
  matchSkillsDeterministic("optimize slow postgres backend query", skills);
  evaluateCommandSafety("git push origin main --force-with-lease");
  scanTextForSecrets('+const db = "postgresql://user:p@ss@host:5432/prod";');
  samples.push(performance.now() - t0);
}
samples.sort((a, b) => a - b);
const p50 = samples[Math.floor(samples.length / 2)];
const p95 = samples[Math.floor(samples.length * 0.95)];

console.log(
  JSON.stringify(
    {
      skillsCount: skills.length,
      iterations: samples.length,
      p50Ms: Number(p50.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
    },
    null,
    2
  )
);
