import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  captureBaselineSnapshot,
  extractUserConstraints,
  verifyConstraintsAgainstGit,
} from "../scripts/constraint-keeper.mjs";

describe("constraint-keeper verbatim extraction & baseSha-to-untracked diff enforcement TDD", () => {
  it("extracts dotted filenames and dependency constraints verbatim without dropping them", () => {
    const c1 = extractUserConstraints("without adding any new dependencies, leave pricing.js alone and don't touch auth/");
    assert.equal(c1.noNewDependencies, true);
    assert.ok(c1.protectedPaths.includes("pricing.js"));
    assert.ok(c1.protectedPaths.some((p) => p.includes("auth")));
    assert.ok(c1.verbatimClauses.length >= 2);
  });

  it("catches violations across committed changes since baseSha, working-tree edits, and untracked files", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ck-git-"));
    try {
      execFileSync("git", ["init"], { cwd: tmp, stdio: "pipe" });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmp, stdio: "pipe" });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp, stdio: "pipe" });
      fs.writeFileSync(path.join(tmp, "pricing.js"), "export const price = 10;\n");
      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "app", dependencies: {} }, null, 2));
      execFileSync("git", ["add", "."], { cwd: tmp, stdio: "pipe" });
      execFileSync("git", ["commit", "-m", "init"], { cwd: tmp, stdio: "pipe" });

      const constraints = extractUserConstraints("without adding any new dependencies, leave pricing.js alone");
      const baseline = captureBaselineSnapshot(tmp, constraints);

      // Clean initially
      assert.equal(verifyConstraintsAgainstGit(tmp, baseline).ok, true);

      // 1) Modify protected file AND commit it (plain `git diff` alone would miss committed edits!)
      fs.writeFileSync(path.join(tmp, "pricing.js"), "export const price = 99;\n");
      execFileSync("git", ["add", "pricing.js"], { cwd: tmp, stdio: "pipe" });
      execFileSync("git", ["commit", "-m", "sneaky edit"], { cwd: tmp, stdio: "pipe" });

      const v1 = verifyConstraintsAgainstGit(tmp, baseline);
      assert.equal(v1.ok, false);
      assert.ok(v1.violations.some((v) => v.includes("pricing.js")));

      // Reset pricing.js, then 2) add untracked file under auth/ & add dependency to package.json
      execFileSync("git", ["reset", "--hard", baseline.baseSha], { cwd: tmp, stdio: "pipe" });
      fs.mkdirSync(path.join(tmp, "auth"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "auth", "bypass.js"), "// new untracked file\n");
      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "app", dependencies: { lodash: "^4.17.21" } }, null, 2));

      const baseline2 = {
        ...baseline,
        constraints: extractUserConstraints("without adding any new dependencies and don't touch auth/"),
      };
      const v2 = verifyConstraintsAgainstGit(tmp, baseline2);
      assert.equal(v2.ok, false);
      assert.ok(v2.violations.some((v) => v.includes("auth/bypass.js")));
      assert.ok(v2.violations.some((v) => v.includes("lodash")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
