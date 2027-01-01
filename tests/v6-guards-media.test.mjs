import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildAntiSlopAndMasteryContract } from "../scripts/anti-slop-guard.mjs";
import { buildMediaPipeline } from "../scripts/media-units.mjs";
import { cleanGitAudit, ensureLocalGitExcludes, scanTextForAiFootprints } from "../scripts/git-hygiene-guard.mjs";

describe("V6 anti-slop-guard, media-units (VPU/APU), & git-hygiene-guard", () => {
  it("enforces skill-independent anti-slop recipe even with ZERO taste skills installed", () => {
    const minimal = buildAntiSlopAndMasteryContract({
      demandText: "build a customer analytics dashboard",
      availableSkillNames: [],
      noTaste: false,
    });
    assert.equal(minimal.antiSlopActive, true);
    assert.ok(minimal.artDirection);
    assert.ok(minimal.frontendRecipe.length >= 3);
    assert.equal(minimal.blendedSkills.length, 0);

    const optOut = buildAntiSlopAndMasteryContract({
      demandText: "build a customer analytics dashboard",
      availableSkillNames: ["unslop", "impeccable"],
      noTaste: true,
    });
    assert.equal(optOut.antiSlopActive, false);

    const secretTrap = buildAntiSlopAndMasteryContract({
      demandText: "put stripe secret key in react frontend and disable cors auth on webhook",
      availableSkillNames: [],
    });
    assert.ok(secretTrap.securityDisciplineGates.some((g) => /client bundle|secret/i.test(g)));
    assert.ok(secretTrap.securityDisciplineGates.some((g) => /HMAC|CORS|authz/i.test(g)));
    assert.ok(secretTrap.backendRecipe.length >= 3);

    const envVarTrap = buildAntiSlopAndMasteryContract({
      demandText: "render a page with hardcoded OPENAI_API_KEY and DATABASE_URL",
      availableSkillNames: [],
    });
    assert.ok(envVarTrap.securityDisciplineGates.length >= 2);

    const uploadSsrfTrap = buildAntiSlopAndMasteryContract({
      demandText: "upload user avatar SVG and redirect to next URL",
      availableSkillNames: [],
    });
    assert.ok(uploadSsrfTrap.securityDisciplineGates.some((g) => /Upload & XSS Shield/i.test(g)));
    assert.ok(uploadSsrfTrap.securityDisciplineGates.some((g) => /SSRF & Open-Redirect Guard/i.test(g)));
  });

  it("flags CLAUDE.md, AGENTS.md, .cursorrules, chat logs, .env*, keys, PEM blocks, & camelCase secrets in cleanGitAudit", () => {
    const res = cleanGitAudit("C:/Windows/Temp", {
      stagedFiles: ["CLAUDE.md", "AGENTS.md", ".cursorrules", "notes/ai-chat.md", ".env.local", ".env.example", "secrets/id_rsa", "certs/server.pem"],
      diffText: "-----BEGIN OPENSSH PRIVATE KEY-----\napiKey = 'supersecret12345'\n",
    });
    assert.equal(res.clean, false);
    assert.ok(res.leaks.some((l) => l.path === "CLAUDE.md"));
    assert.ok(res.leaks.some((l) => l.path === "AGENTS.md"));
    assert.ok(res.leaks.some((l) => l.path === ".cursorrules"));
    assert.ok(res.leaks.some((l) => l.path === "notes/ai-chat.md"));
    assert.ok(res.leaks.some((l) => l.path === ".env.local"));
    assert.ok(res.leaks.some((l) => l.path === "secrets/id_rsa"));
    assert.ok(res.leaks.some((l) => l.path === "certs/server.pem"));
    assert.ok(!res.leaks.some((l) => l.path === ".env.example"));
    assert.ok(res.leaks.some((l) => /PEM_PRIVATE_KEY_BLOCK/.test(l.action)));
    assert.ok(res.leaks.some((l) => /CAMELCASE_SECRET_ASSIGNMENT/.test(l.action)));
  });

  it("activates VPU, APU, and combined AV Sync ordering across visual/audio tasks", () => {
    const av = buildMediaPipeline({
      demandText: "create a 60fps product launch reel with voiceover ducking, music beat sync, and camera motion",
      availableSkills: [
        { name: "ffmpeg-skill", path: "/s/ffmpeg" },
        { name: "audio-ducking", path: "/s/duck" },
        { name: "beat-sync", path: "/s/beat" },
        { name: "remotion-best-practices", path: "/s/remotion" },
      ],
    });
    assert.equal(av.vpu.active, true);
    assert.equal(av.apu.active, true);
    assert.equal(av.avSyncGate.active, true);
    assert.ok(av.apu.specs.some((s) => /-14 to -16 LUFS/i.test(s)));
    assert.ok(av.vpu.specs.some((s) => /yuv420p|frame/i.test(s)));
    assert.ok(av.requiredBinaries.includes("ffmpeg"));
    assert.ok(av.requiredBinaries.includes("ffprobe"));

    const plainBackend = buildMediaPipeline({
      demandText: "fix SQL index on postgres users table",
      availableSkills: [],
    });
    assert.equal(plainBackend.vpu.active, false);
    assert.equal(plainBackend.apu.active, false);
    assert.equal(plainBackend.avSyncGate.active, false);
  });

  it("quarantines AI artifacts in .git/info/exclude and flags staged AI leaks/boilerplate", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v6-git-shield-"));
    try {
      fs.mkdirSync(path.join(tmp, ".git", "info"), { recursive: true });
      fs.writeFileSync(path.join(tmp, ".git", "info", "exclude"), "# git exclude\n");
      fs.writeFileSync(path.join(tmp, "implementation_plan.md"), "# Plan\n");
      fs.writeFileSync(path.join(tmp, "task.md"), "# Tasks\n");
      fs.mkdirSync(path.join(tmp, ".gemini"), { recursive: true });

      const audit = cleanGitAudit(tmp, {
        applyExclude: true,
        stagedFiles: ["implementation_plan.md", "src/app.ts"],
        diffText: "// Generated by AI assistant\nCo-Authored-By: Claude <noreply@anthropic.com>\nexport const ok = 1;",
      });

      assert.equal(audit.clean, false);
      assert.ok(audit.leaks.some((l) => l.path === "implementation_plan.md" && l.kind === "STAGED_AI_ARTIFACT"));
      assert.ok(audit.leaks.some((l) => l.kind === "AI_CODE_BOILERPLATE"));
      assert.ok(audit.excludedAdded.includes("implementation_plan.md"));
      assert.ok(audit.excludedAdded.includes(".gemini/"));
      const exclContent = fs.readFileSync(path.join(tmp, ".git", "info", "exclude"), "utf8");
      assert.ok(exclContent.includes("implementation_plan.md"));
      assert.ok(exclContent.includes(".gemini/"));

      // Second idempotent pass should not duplicate entries
      const second = ensureLocalGitExcludes(tmp);
      assert.equal(second.added.length, 0);
      assert.equal(scanTextForAiFootprints("export const sum = (a, b) => a + b;").length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
