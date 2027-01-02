---
name: media-pipeline
description: Use when producing video reels, FFmpeg encodes, Remotion animations, subtitles, audio ducking, or background music mixes requiring LUFS loudness and AV sync.
---

# Media Pipeline (VPU & APU)

Generates synchronized audio-first loudness (`-14` to `-16 LUFS`, sidechain ducking) and visual encoding (`yuv420p` H.264/MP4, `pixelRatio <= 2`) specs using context-aware triggers that ignore unrelated developer phrases like *"docker volume"* or *"visual studio"*.

## Steps

1. Write the media brief to a file using the host file tool, then run:
   ```bash
   node scripts/media-pipeline.mjs --demand-file /tmp/demand.txt
   ```
2. Execute **Wave 0 Audio -> Wave 1 Visual Cuts -> Wave 2 `ffprobe` / frame QA** whenever `avSyncGate.active` is true.
