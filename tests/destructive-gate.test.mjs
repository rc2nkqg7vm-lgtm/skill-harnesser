import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { evaluateCommandSafety, runClaudePreToolUseHook } from "../scripts/destructive-gate.mjs";

describe("destructive-gate fail-closed pre-command TDD", () => {
  it("allows ONLY strictly read-only single commands and never auto-allows npm test or chained commands", () => {
    assert.equal(evaluateCommandSafety("git status").decision, "ALLOW");
    assert.equal(evaluateCommandSafety("git diff HEAD~1").decision, "ALLOW");
    assert.equal(evaluateCommandSafety("git log -n 5 --oneline").decision, "ALLOW");
    assert.equal(evaluateCommandSafety("git branch --show-current").decision, "ALLOW");

    // npm test runs arbitrary project scripts -> must require confirmation
    assert.equal(evaluateCommandSafety("npm test").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("npm run build").decision, "REQUIRE_CONFIRM");

    // Chained, piped, redirected, or subshell commands -> must require confirmation
    assert.equal(evaluateCommandSafety("git status && rm -rf /tmp/x").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("git log | sh").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("echo $(id)").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("git diff > out.txt").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("git branch -D feature").decision, "REQUIRE_CONFIRM");
  });

  it("blocks destructive SQL/Git/shell commands and confirms --force-with-lease on shared branches", () => {
    assert.equal(evaluateCommandSafety("psql -c 'DROP TABLE users;'").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("psql -c 'TRUNCATE orders;'").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("sqlite3 app.db 'DELETE FROM sessions;'").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("git push origin main --force").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("git push origin main -f").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("git reset --hard HEAD~1").decision, "REQUIRE_CONFIRM");
    assert.equal(evaluateCommandSafety("rm -rf ./build").decision, "REQUIRE_CONFIRM");

    // --force-with-lease also rewrites remote history and requires confirmation
    const lease = evaluateCommandSafety("git push origin main --force-with-lease");
    assert.equal(lease.decision, "REQUIRE_CONFIRM");
    assert.ok(lease.reasons.some((r) => /force-with-lease/i.test(r)));

    // CSS/UI words must NOT trigger destructive shell/SQL rules when benign
    const customCmd = evaluateCommandSafety("node scripts/render-shadow.mjs");
    assert.equal(customCmd.matchedRules.length, 0);
  });

  it("fails closed (exit code 2 / deny) when Claude Code PreToolUse hook receives malformed input or blocked command", () => {
    const blocked = runClaudePreToolUseHook(JSON.stringify({ tool_name: "Bash", tool_input: { command: "rm -rf /" } }));
    assert.equal(blocked.exitCode, 2);
    assert.equal(blocked.output.hookSpecificOutput.permissionDecision, "ask");

    const malformed = runClaudePreToolUseHook("{bad-json");
    assert.equal(malformed.exitCode, 2);
    assert.equal(malformed.output.hookSpecificOutput.permissionDecision, "deny");

    // CLI subprocess fails closed on malformed stdin too
    let errCode = 0;
    try {
      execFileSync(process.execPath, ["scripts/destructive-gate.mjs", "--hook", "claude-code"], {
        input: "{not-json",
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (e) {
      errCode = e.status;
    }
    assert.equal(errCode, 2);
  });
});
