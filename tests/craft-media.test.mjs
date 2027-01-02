import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { buildAntiSlopAndMasteryContract, matchCraftCatalog } from "../scripts/craft-mastery.mjs";
import { buildMediaPipeline } from "../scripts/media-pipeline.mjs";

describe("craft-mastery & media-pipeline restored V7 features with V8 bug fixes", () => {
  it("provides anti-slop UI & backend mastery recipes and craft/CBSE catalog without overclaiming installed skills", () => {
    const webContract = buildAntiSlopAndMasteryContract({ demandText: "redesign SaaS billing dashboard and Stripe webhook" });
    assert.equal(webContract.antiSlopActive, true);
    assert.ok(webContract.frontendRecipe.length >= 3);
    assert.ok(webContract.backendRecipe.length >= 2);

    // Art direction, creative tokens, typography, motion curve, and cross-pillar remixes must be rich & tailored
    assert.ok(webContract.creativeBrief && webContract.creativeBrief.paletteTokens && webContract.creativeBrief.motionCurve);
    assert.ok(Array.isArray(webContract.creativeBrief.remixIdeas) && webContract.creativeBrief.remixIdeas.length >= 2);
    assert.ok(webContract.creativeBrief.pillarBlend.length >= 2);

    // Simple button-label typo should NOT trigger heavy UI redesign boilerplate
    const typoContract = buildAntiSlopAndMasteryContract({ demandText: "fix the typo in the button label" });
    assert.equal(typoContract.antiSlopActive, false);

    // Craft + CBSE school-project catalog entries work cleanly
    const webCraft = matchCraftCatalog("make my landing website look sleek with shaders and gsap motion", []);
    assert.ok(webCraft.some((c) => /Taste|UI|Motion|Texture|Worlds/i.test(c.pillar)));
    const schoolCraft = matchCraftCatalog("create an aesthetic CBSE class 12 investigatory project file", []);
    assert.ok(schoolCraft.some((c) => c.pillar === "Projects"));

    // Must accurately mark external skills NOT installed locally when none exist in installedSkills=[]
    assert.ok(webCraft.every((c) => c.installedLocally === false && !/Load installed/i.test(c.usageHint)));
    const catalogDoc = fs.readFileSync(path.resolve("references/craft-catalog.md"), "utf8");
    assert.equal(/\*\(Installed\)\*|All 23 tools\/skills .* installed/i.test(catalogDoc), false);
  });

  it("triggers VPU/APU on genuine video/audio tasks while blocking false positives on docker volume / sound right / visual studio", () => {
    assert.equal(buildMediaPipeline({ demandText: "inspect the docker volume" }).apu.active, false);
    assert.equal(buildMediaPipeline({ demandText: "does this plan sound right" }).apu.active, false);
    assert.equal(buildMediaPipeline({ demandText: "open in visual studio code" }).vpu.active, false);

    const av = buildMediaPipeline({
      demandText: "render 1080p remotion video reel with ffmpeg subtitles and duck background music loudness to -14 LUFS",
    });
    assert.equal(av.vpu.active, true);
    assert.equal(av.apu.active, true);
    assert.equal(av.avSyncGate.active, true);
    assert.ok(av.avSyncGate.waveOrder.length >= 2);
  });
});
