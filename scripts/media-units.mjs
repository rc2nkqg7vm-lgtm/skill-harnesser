/**
 * V6 Media Units (Visual Processing Unit + Audio Processing Unit + AV Sync Gate):
 * Routes across the 131+ visual/audio/video/3D skills and attaches production specs.
 */

const VPU_RE =
  /\b(video|reel|clip|mp4|webm|remotion|ffmpeg|camera[- ]motion|colour[- ]grade|color[- ]grade|motion[- ]graphics|subtitle|caption|fps|1080p|4k|frame|frames|thumbnail|canva|kling|invideo|threejs|glsl|shader|pixelcore|sprite|poster|visual)\b/i;

const APU_RE =
  /\b(audio|voice|voiceover|narration|tts|speech|music|sfx|sound|ducking|audio[- ]ducking|music[- ]bed|beat[- ]sync|lufs|loudness|podcast|wav|mp3|aac|volume)\b/i;

const VPU_SKILL_HINTS = [
  "ffmpeg-skill",
  "remotion-best-practices",
  "motion-graphics",
  "camera-motion",
  "colour-grade",
  "invideo",
  "kling-ai",
  "threejs",
  "glsl-studies",
  "cloud-lab",
  "pixelcore",
];

const APU_SKILL_HINTS = [
  "audio-ducking",
  "music-bed",
  "beat-sync",
  "beat-sync-edit",
  "ffmpeg-skill",
  "sinch-voice-api",
];

export function buildMediaPipeline({ demandText = "", availableSkills = [] } = {}) {
  const lower = (demandText || "").toLowerCase();
  const vpuActive = VPU_RE.test(lower);
  const apuActive = APU_RE.test(lower);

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
  const vpuSkills = vpuActive ? pick(VPU_SKILL_HINTS) : [];
  const apuSkills = apuActive ? pick(APU_SKILL_HINTS) : [];

  const vpuSpecs = vpuActive
    ? [
        "Encode exported video as yuv420p H.264/MP4 at locked target FPS (30/60fps) with sRGB color consistency.",
        "Cap WebGL/3D canvas pixelRatio <= 2, wrap browser motion inside prefers-reduced-motion, and inspect rendered frame/screenshot output.",
      ]
    : [];

  const apuSpecs = apuActive
    ? [
        "Normalize combined master loudness to -14 to -16 LUFS (true peak <= -1.0 dBTP) with ffprobe stream validation.",
        "Apply automatic sidechain/keyframed music ducking (-12 dB to -18 dB) under narration and trim dead leading/trailing silence.",
      ]
    : [];

  const avSyncActive = vpuActive && apuActive;
  const requiredBinaries = [];
  if (/\b(ffmpeg|ffprobe|mp4|wav|mp3|reel|clip|ducking|beat[- ]sync|lufs|video|audio)\b/i.test(lower)) {
    requiredBinaries.push("ffmpeg", "ffprobe");
  }

  return {
    vpu: { active: vpuActive, skills: vpuSkills.map((s) => ({ name: s.name, path: s.path })), specs: vpuSpecs },
    apu: { active: apuActive, skills: apuSkills.map((s) => ({ name: s.name, path: s.path })), specs: apuSpecs },
    avSyncGate: {
      active: avSyncActive,
      waveOrder: avSyncActive
        ? [
            "Wave 0 (Audio Lock): Finalize voiceover/narration timing, music bed & beat markers first.",
            "Wave 1 (Visual Timing): Cut scenes, motion graphics & Remotion/FFmpeg filters to locked audio timestamps.",
            "Wave 2 (AV QA): Probe stream codecs via ffprobe, verify -14..-16 LUFS, and visually inspect rendered key frames.",
          ]
        : [],
    },
    requiredBinaries,
  };
}
