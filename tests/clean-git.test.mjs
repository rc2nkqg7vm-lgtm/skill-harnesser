import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { cleanGitAudit, extractUriCredentials, parseAddedDiffLines, scanTextForSecrets } from "../scripts/clean-git.mjs";

describe("clean-git added-line scanning & opt-in team policy TDD", () => {
  it("detects short (<4 char) and raw-@ DB/service URI passwords while ignoring placeholders", () => {
    assert.equal(extractUriCredentials("postgres://admin:SuperSecret99@db.example.com:5432/prod").length, 1);
    assert.equal(extractUriCredentials("postgresql://app:pw@10.0.0.5/appdb").length, 1);
    assert.equal(extractUriCredentials("redis://:a@cache.internal:6379/0").length, 1);
    assert.equal(extractUriCredentials("postgres://user:p@ss@word@db.internal:5432/app").length, 1);
    assert.equal(extractUriCredentials("postgresql://user:password@localhost/db").length, 0);
  });

  it("scans ONLY added (+) lines in diffs so removing a secret passes cleanly", () => {
    const deleteSecretDiff = [
      "diff --git a/src/config.js b/src/config.js",
      "--- a/src/config.js",
      "+++ b/src/config.js",
      "@@ -1,2 +1,1 @@",
      '-const apiKey = "sk-proj-1234567890abcdef12345";',
      '-const db = "postgresql://user:pw@host:5432/prod";',
      "+const apiKey = process.env.API_KEY;",
    ].join("\n");

    const addedOnly = parseAddedDiffLines(deleteSecretDiff);
    assert.equal(addedOnly, "const apiKey = process.env.API_KEY;");
    assert.equal(scanTextForSecrets(addedOnly).length, 0);

    const deleteRes = cleanGitAudit("/tmp/nonexistent", {
      stagedFiles: ["src/config.js"],
      diffText: deleteSecretDiff,
    });
    assert.equal(deleteRes.clean, true);
    assert.equal(deleteRes.leaks.length, 0);

    const addSecretDiff = [
      "diff --git a/src/config.js b/src/config.js",
      "--- a/src/config.js",
      "+++ b/src/config.js",
      "@@ -1 +1,2 @@",
      '+const db = "redis://:my@secret@cache.internal:6379/0";',
    ].join("\n");
    const addRes = cleanGitAudit("/tmp/nonexistent", {
      stagedFiles: ["src/config.js"],
      diffText: addSecretDiff,
    });
    assert.equal(addRes.clean, false);
    assert.ok(addRes.leaks.some((l) => l.kind === "STAGED_SECRET_LEAK"));
  });

  it("keeps CLAUDE.md/AGENTS.md and Co-Authored-By trailers opt-in for teams", () => {
    const teamDiff = [
      "diff --git a/docs.md b/docs.md",
      "+++ b/docs.md",
      "@@ -0,0 +1 @@",
      "+Co-Authored-By: Claude <noreply@anthropic.com>",
    ].join("\n");

    const defaultAudit = cleanGitAudit("/tmp/nonexistent", {
      stagedFiles: ["CLAUDE.md", "AGENTS.md"],
      diffText: teamDiff,
    });
    assert.equal(defaultAudit.clean, true);

    const strictAudit = cleanGitAudit("/tmp/nonexistent", {
      stagedFiles: ["CLAUDE.md", "AGENTS.md"],
      diffText: teamDiff,
      hideAgentDocs: true,
      stripAiTrailers: true,
    });
    assert.equal(strictAudit.clean, false);
    assert.ok(strictAudit.leaks.some((l) => l.kind === "STAGED_AI_ARTIFACT"));
    assert.ok(strictAudit.leaks.some((l) => l.kind === "AI_CODE_BOILERPLATE"));
  });
});
