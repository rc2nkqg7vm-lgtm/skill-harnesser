#!/usr/bin/env node
/**
 * Cross-platform sequential test runner compatible with Node >= 20 on
 * Windows, macOS, and Linux without --test-isolation flag differences.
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

for (const file of files) {
  const fullPath = path.join(testsDir, file);
  console.log(`\n=== Running ${file} ===`);
  const res = spawnSync(process.execPath, ["--test", fullPath], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

console.log(`\n[PASS] All ${files.length} test suites passed cleanly.`);
