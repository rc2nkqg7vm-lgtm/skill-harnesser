#!/usr/bin/env node
/**
 * Visual & Audio Media Pipeline Orchestrator (VPU + APU + AV Sync Gate):
 * Context-aware triggers prevent false positives on phrases like
 * "docker volume", "sound right", or "visual studio code".
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const STRONG_VPU_RE =
  /\b(?:video|reel|mp4|webm|remotion|ffmpeg|camera[- ]motion|colour[- ]grade|color[- ]grade|motion[- ]graphics|subtitle|subtitles|fps|1080p|4k|threejs|glsl|shader|pixelcore)\b/i;

const CONTEXT_VISUAL_RE =
  /(?:\bvisual\b(?!\s+studio\b)[^\n]{0,40}\b(?:effect|shader|canvas|video|reel|animation|render|3d|ui)\b|\b(?:render|encode|export|keyframe|video|animation)\b[^\n]{0,40}\b(?:frame|frames|thumbnail)\b)/i;

const STRONG_APU_RE =
  /\b(?:audio|voiceover|narration|tts|sfx|audio[- ]ducking|music[- ]bed|beat[- ]sync|lufs|loudness|podcast|wav|mp3|aac)\b/i;

const CONTEXT_AUDIO_RE =
  /(?:\bvolume\b[^\n]{0,40}\b(?:audio|sound|music|loudness|lufs|db|gain|mixer|track|ducking)\b|\b(?:audio|music|ducking|loudness|db|normalize)\b[^\n]{0,40}\bvolume\b|\bsound\b[^\n]{0,40}\b(?:effect|effects|design|mix|track|music|wave|audio|ducking|sfx)\b|\bmusic\b[^\n]{0,40}\b(?:bed|track|ducking|mix|fade|audio|video)\b)/i;

const VPU_SKILL_HINTS = ["ffmpeg-skill", "remotion-best-practices", "motion-graphics", "camera-motion", "colour-grade", "threejs", "glsl-studies"];
const APU_SKILL_HINTS = ["audio-ducking", "music-bed", "beat-sync", "ffmpeg-skill"];

export function buildMediaPipeline({ demandText = "", availableSkills = [] } = {}) {
  const lower = String(demandText || "").toLowerCase();
  const vpuActive = STRONG_VPU_RE.test(lower) || CONTEXT_VISUAL_RE.test(lower);
  const apuActive = STRONG_APU_RE.test(lower) || CONTEXT_AUDIO_RE.test(lower);

  if (!vpuActive && !apuActive) {
    return {
      vpu: { active: false, skills: [], specs: [] },
      apu: { active: false, skills: [], specs: [] },
      avSyncGate: { active: false, waveOrder: [] },
      requiredBinaries: [],
    };
  }

  const byName = new Map();
  for (const s of availableSkills) {
    const k = (s.nameLower || s.name || "").toLowerCase();
    if (!byName.has(k)) byName.set(k, s);
  }
  const pick = (hints) => hints.map((h) => byName.get(h)).filter(Boolean).slice(0, 4);

  const vpuSpecs = vpuActive
    ? [
        "Encode exported video as yuv420p H.264/MP4 at locked target FPS (30/60fps) with sRGB consistency.",
        "Cap WebGL/3D canvas pixelRatio <= 2 and respect prefers-reduced-motion guards.",
      ]
    : [];

  const apuSpecs = apuActive
    ? [
        "Normalize combined master loudness to -14 to -16 LUFS (true peak <= -1.0 dBTP) with ffprobe validation.",
        "Apply sidechain/keyframed music ducking (-12 dB to -18 dB) under voiceover and trim dead silence.",
      ]
    : [];

  const waveOrder = [];
  if (apuActive && vpuActive) {
    waveOrder.push(
      "Wave 0 (Audio First): Lock voiceover + ducked music timings and loudnorm (-14..-16 LUFS) before locking visual cuts.",
      "Wave 1 (Visual Cuts): Align motion transitions and captions on locked audio beats/timestamps.",
      "Wave 2 (AV Mux & Proof): Mux H.264/AAC MP4 and verify stream sync + frame/amplitude bounds via ffprobe."
    );
  } else if (vpuActive) {
    waveOrder.push("Visual Proof: Render sample frame/video output and inspect pixel aspect + motion pacing.");
  } else if (apuActive) {
    waveOrder.push("Audio Proof: Verify integrated LUFS, true peak <= -1.0 dBTP, and non-clipping mixes via ffprobe.");
  }

  return {
    vpu: { active: vpuActive, skills: vpuActive ? pick(VPU_SKILL_HINTS) : [], specs: vpuSpecs },
    apu: { active: apuActive, skills: apuActive ? pick(APU_SKILL_HINTS) : [], specs: apuSpecs },
    avSyncGate: { active: vpuActive && apuActive, waveOrder },
    requiredBinaries: ["ffmpeg", "ffprobe"],
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let demandFile = "";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--demand-file" && i + 1 < argv.length) demandFile = argv[++i];
  }
  if (!demandFile) {
    console.log("Usage: node scripts/media-pipeline.mjs --demand-file <txt>");
    process.exit(0);
  }
  const text = fs.readFileSync(path.resolve(demandFile), "utf8");
  console.log(JSON.stringify(buildMediaPipeline({ demandText: text }), null, 2));
}
