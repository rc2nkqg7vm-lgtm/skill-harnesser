/**
 * Semantic Progressive Context Slicer (V6):
 * Ranks bundled rules/*.md, references/*.md, and docs/*.md inside multi-file skill packs
 * using 256-dim cosine similarity against the active facet so only the top K slices load.
 */

import fs from "node:fs";
import path from "node:path";
import { cosineSimilarity, embedText } from "./neural-brain.mjs";

const SLICE_DIRS = ["rules", "references", "docs", "examples"];
const SLICER_CANDIDATE_CACHE = new Map();

function loadSliceCandidates(baseDir) {
  if (SLICER_CANDIDATE_CACHE.has(baseDir)) {
    return SLICER_CANDIDATE_CACHE.get(baseDir);
  }
  const candidates = [];

  for (const sub of SLICE_DIRS) {
    const dirPath = path.join(baseDir, sub);
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isFile() || !/\.(md|txt)$/i.test(ent.name) || /^_(template|sections)\.md$/i.test(ent.name)) continue;
      const fullPath = path.join(dirPath, ent.name);
      try {
        const content = fs.readFileSync(fullPath, "utf8");
        const firstHeading = (content.match(/^#{1,2}\s+(.+)$/m) || [])[1] || ent.name;
        const relPath = `${sub}/${ent.name}`;
        const heading = firstHeading.trim();
        candidates.push({
          relPath,
          path: fullPath,
          heading,
          hay: `${relPath} ${heading}`.toLowerCase(),
          docVec: embedText(`${relPath.replace(/[-_/]/g, " ")} ${heading} ${content.slice(0, 1200)}`),
        });
      } catch {
        // Ignore unreadable doc
      }
    }
  }

  if (SLICER_CANDIDATE_CACHE.size >= 256) SLICER_CANDIDATE_CACHE.clear();
  SLICER_CANDIDATE_CACHE.set(baseDir, candidates);
  return candidates;
}

export function sliceSkillContext(skillMdPath, queryText = "", topK = 3) {
  if (!skillMdPath) return { totalSubFiles: 0, topFiles: [] };
  const baseDir = path.dirname(skillMdPath);
  const candidates = loadSliceCandidates(baseDir);

  if (candidates.length === 0) return { totalSubFiles: 0, topFiles: [] };

  const qVec = embedText(queryText);
  const qToks = queryText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  const scored = candidates.map((c) => {
    const cos = cosineSimilarity(qVec, c.docVec);
    const lexHits = qToks.filter((t) => c.hay.includes(t)).length;
    return {
      relPath: c.relPath,
      path: c.path,
      heading: c.heading,
      score: Math.round((cos + lexHits * 0.12) * 1000) / 1000,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath));
  return {
    totalSubFiles: candidates.length,
    topFiles: scored.slice(0, topK),
  };
}
