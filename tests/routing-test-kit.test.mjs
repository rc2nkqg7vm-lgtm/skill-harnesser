import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  discoverInstalledSkills,
  evaluateRoutingSuite,
  matchSkillsDeterministic,
} from "../scripts/routing-test-kit.mjs";

const STUB_SKILLS = [
  { name: "react-ui", description: "Use when building React components, hooks, TSX interfaces, and dark mode UI.", path: "react-ui/SKILL.md" },
  { name: "postgres-review", description: "Use when optimizing slow PostgreSQL SQL queries, indexes, and EXPLAIN plans.", path: "postgres-review/SKILL.md" },
  { name: "auth-security", description: "Use when implementing OAuth login sessions, JWT verification, and RBAC auth.", path: "auth-security/SKILL.md" },
  { name: "tdd", description: "Use when reproducing bugs or writing failing tests before implementing production fixes.", path: "tdd/SKILL.md" },
  { name: "docker-deploy", description: "Use when building Dockerfiles, container images, and CI deployment workflows.", path: "docker-deploy/SKILL.md" },
  { name: "copywriting", description: "Use when writing landing page headlines, product marketing copy, and CTAs.", path: "copywriting/SKILL.md" },
];

describe("routing-test-kit threshold gating & multi-host plugin discovery TDD", () => {
  it("discovers Claude Code ~/.claude/plugins alongside ~/.gemini/config/plugins and flags untrusted repo skills", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rtk-disc-"));
    const home = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(home, ".claude", "plugins", "cache", "my-plug", "skills", "cl-skill"), { recursive: true });
    fs.writeFileSync(
      path.join(home, ".claude", "plugins", "cache", "my-plug", "skills", "cl-skill", "SKILL.md"),
      "---\nname: cl-skill\ndescription: Use when testing Claude plugin discovery.\n---\n# Claude\n"
    );
    fs.mkdirSync(path.join(repo, ".claude", "skills", "repo-skill"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, ".claude", "skills", "repo-skill", "SKILL.md"),
      "---\nname: repo-skill\ndescription: Use when inside this untrusted repo.\n---\n# Repo\n"
    );

    try {
      const found = discoverInstalledSkills({ homeDir: home, cwd: repo });
      const cl = found.find((s) => s.name === "cl-skill");
      const rs = found.find((s) => s.name === "repo-skill");
      assert.ok(cl, "Should discover nested ~/.claude/plugins skill");
      assert.equal(cl.untrustedProjectSkill, false);
      assert.ok(rs, "Should find workspace skill");
      assert.equal(rs.untrustedProjectSkill, true);
      assert.equal(rs.requiresApproval, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("achieves 100% empty return on unrelated/trivial prompts and >=90% Top-1 recall on matched prompts", () => {
    // Regression check: tbh must NOT rewrite to idk or trigger bogus matches
    assert.deepEqual(matchSkillsDeterministic("tbh just fix the typo in the button label", STUB_SKILLS).selected, []);

    const suite = [
      // No-skill trivial/unrelated prompts (MUST return [])
      { prompt: "Fix the typo in the button label", expected: null },
      { prompt: "Rename variable foo to bar", expected: null },
      { prompt: "What does this regex do", expected: null },
      { prompt: "Write a haiku about autumn", expected: null },
      { prompt: "Bump lodash to the latest patch", expected: null },
      { prompt: "Collapse the sidebar at 768px", expected: null },
      { prompt: "Format dates in UTC timezone", expected: null },
      { prompt: "Sort this JSON array alphabetically", expected: null },
      // Skill-matching prompts (MUST pick expected Top-1)
      { prompt: "Add a dark mode toggle in our React component", expected: "react-ui" },
      { prompt: "Dashboard PostgreSQL query takes 12 seconds under EXPLAIN", expected: "postgres-review" },
      { prompt: "Login page should accept Google OAuth sessions", expected: "auth-security" },
      { prompt: "GitHub Actions to build and deploy a Dockerfile container image", expected: "docker-deploy" },
      { prompt: "Write failing tests first using TDD before changing code", expected: "tdd" },
      { prompt: "Rewrite pricing landing page headlines and CTA copy", expected: "copywriting" },
    ];

    const evalRes = evaluateRoutingSuite(suite, STUB_SKILLS);
    assert.equal(evalRes.emptyPassRate, 1, `Expected 100% empty on no-skill prompts, got ${JSON.stringify(evalRes.failures)}`);
    assert.ok(evalRes.truePositiveRate >= 0.9, `Expected >=90% TP rate, got ${evalRes.truePositiveRate}`);

    // Vague & typo-ridden creative prompt expansion ("websit", "supr cool") MUST recover matching UI/motion skills
    const vagueFuzzy = matchSkillsDeterministic("make my websit look supr cool and sleek", STUB_SKILLS);
    assert.ok(vagueFuzzy.selected.some((s) => s.name === "react-ui"), `Expected react-ui for vague creative ask, got ${JSON.stringify(vagueFuzzy.selected)}`);
    assert.ok(Array.isArray(vagueFuzzy.typoFixes) && vagueFuzzy.typoFixes.some((t) => t.corrected === "website"));
  });
});
