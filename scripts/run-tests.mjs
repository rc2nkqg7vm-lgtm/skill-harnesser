#!/usr/bin/env node
/**
 * Sequential test runner compatible with Node >= 20 on Windows, macOS, and Linux.
 * Runs ALL test files even after a failure and prints an aggregated summary.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testsDir = path.join(rootDir, "tests");
const files = fs
  .readdirSync(testsDir)
  .filter((f) => f.endsWith(".test.mjs"))
  .sort();

const failures = [];
for (const file of files) {
  const fullPath = path.join(testsDir, file);
  console.log(`\n=== Running ${file} ===`);
  const res = spawnSync(process.execPath, ["--test", fullPath], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    failures.push({ file, status: res.status ?? 1 });
  }
}

console.log(`\n=== Test Summary: ${files.length - failures.length}/${files.length} suites passed ===`);
if (failures.length > 0) {
  for (const f of failures) {
    console.error(`[FAIL] ${f.file} (exit ${f.status})`);
  }
  process.exit(1);
}
console.log(`[PASS] All ${files.length} test suites passed cleanly.`);
