/**
 * Split metadata JSON + raw binary Float32Array embedding cache with per-file
 * mtimeMs/size validation and SHA-256 content-hash tracking for incremental updates.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CACHE_VERSION = 3;
const META_FILENAME = "index-meta-v3.json";
const BIN_FILENAME = "embeddings-v3.bin";

export function computeContentHash(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function computeSkillSubDirSig(filePath) {
  const baseDir = path.dirname(filePath);
  let maxSig = 0;
  for (const sub of ["rules", "references", "docs"]) {
    const subDir = path.join(baseDir, sub);
    try {
      const st = fs.statSync(subDir);
      if (st.isDirectory()) {
        maxSig += Math.round(st.mtimeMs);
        const ents = fs.readdirSync(subDir, { withFileTypes: true });
        for (const ent of ents) {
          if (!ent.isFile()) continue;
          try {
            const fst = fs.statSync(path.join(subDir, ent.name));
            maxSig += Math.round(fst.mtimeMs) + fst.size;
          } catch {
            // Ignore transient unreadable subfile
          }
        }
      }
    } catch {
      // Subdir absent
    }
  }
  return maxSig;
}

function listCandidateFiles(roots) {
  const liveFiles = new Map();
  for (const root of roots) {
    let entries;
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      let filePath = null;
      if (root.kind === "skill" || (!root.kind && (entry.isDirectory() || entry.isSymbolicLink()))) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        filePath = path.join(root.dir, entry.name, "SKILL.md");
      } else {
        if (!entry.isFile() && !entry.isSymbolicLink()) continue;
        const lower = entry.name.toLowerCase();
        if ((!lower.endsWith(".md") && !lower.endsWith(".mdc")) || lower === "readme.md") continue;
        filePath = path.join(root.dir, entry.name);
      }
      if (!filePath || liveFiles.has(filePath)) continue;
      try {
        const st = fs.statSync(filePath);
        if (st.isFile()) {
          liveFiles.set(filePath, {
            mtimeMs: st.mtimeMs,
            size: st.size,
            kind: root.kind || "skill",
            tier: root.tier,
            source: root.source,
          });
        }
      } catch {
        // Missing SKILL.md inside subdirectory
      }
    }
  }
  return liveFiles;
}

function listLivePathsQuick(roots) {
  const paths = [];
  const metaByPath = [];
  const multiRoot = roots.length > 1;
  const seen = multiRoot ? new Set() : null;
  for (let r = 0; r < roots.length; r += 1) {
    const root = roots[r];
    let entries;
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const isSkill = root.kind === "skill";
    const baseDir = root.dir.endsWith(path.sep) ? root.dir : root.dir + path.sep;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      let filePath = null;
      if (isSkill || (!root.kind && (entry.isDirectory() || entry.isSymbolicLink()))) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        filePath = `${baseDir}${entry.name}${path.sep}SKILL.md`;
      } else {
        if (!entry.isFile() && !entry.isSymbolicLink()) continue;
        const lower = entry.name.toLowerCase();
        if ((!lower.endsWith(".md") && !lower.endsWith(".mdc")) || lower === "readme.md") continue;
        filePath = `${baseDir}${entry.name}`;
      }
      if (seen) {
        if (seen.has(filePath)) continue;
        seen.add(filePath);
      }
      paths.push(filePath);
      metaByPath.push(root);
    }
  }
  return { paths, metaByPath };
}

const noopNull = () => null;
const decodedCacheMemo = new Map();

export async function loadValidatedCacheAsync(cacheDir, roots, opts = {}) {
  const embedDim = opts.embedDim || 256;
  const metaPath = path.join(cacheDir, META_FILENAME);
  const binPath = path.join(cacheDir, BIN_FILENAME);

  const { paths, metaByPath } = listLivePathsQuick(roots);
  const statPromises = new Array(paths.length);
  for (let i = 0; i < paths.length; i += 1) {
    statPromises[i] = fs.promises.stat(paths[i]).catch(noopNull);
  }

  let meta = null;
  let aligned = null;
  let cachedByPath = null;
  const memo = decodedCacheMemo.get(metaPath);
  const metaStatPromise = memo ? fs.promises.stat(metaPath).catch(noopNull) : Promise.resolve(null);
  const [metaStatCheck, stats] = await Promise.all([metaStatPromise, Promise.all(statPromises)]);

  if (
    memo &&
    metaStatCheck &&
    memo.mtimeMs === metaStatCheck.mtimeMs &&
    memo.size === metaStatCheck.size &&
    memo.embedDim === embedDim
  ) {
    meta = memo.meta;
    aligned = memo.aligned;
    cachedByPath = memo.cachedByPath;
  } else {
    let metaHandle = null;
    try {
      metaHandle = await fs.promises.open(metaPath, "r").catch(noopNull);
      if (metaHandle) {
        const [freshStat, metaStr, binData] = await Promise.all([
          metaHandle.stat().catch(noopNull),
          metaHandle.readFile("utf8").catch(noopNull),
          fs.promises.readFile(binPath).catch(noopNull),
        ]);
        if (freshStat && metaStr && binData) {
          const parsed = JSON.parse(metaStr);
          const expBytes = parsed && Array.isArray(parsed.entries) ? parsed.entries.length * embedDim * 4 : 0;
          if (
            parsed &&
            parsed.version === CACHE_VERSION &&
            parsed.embedDim === embedDim &&
            Array.isArray(parsed.entries) &&
            binData.byteLength >= expBytes
          ) {
            meta = parsed;
            if (binData.byteOffset % 4 === 0) {
              aligned = new Float32Array(binData.buffer, binData.byteOffset, parsed.entries.length * embedDim);
            } else {
              const copyBuf = new Uint8Array(expBytes);
              copyBuf.set(binData.subarray(0, expBytes));
              aligned = new Float32Array(copyBuf.buffer);
            }
            cachedByPath = new Map();
            for (let idx = 0; idx < meta.entries.length; idx += 1) {
              const rec = meta.entries[idx];
              if (!rec || !rec.path) continue;
              rec.embedIndex = idx;
              cachedByPath.set(rec.path, rec);
            }
            if (decodedCacheMemo.size >= 8) decodedCacheMemo.clear();
            decodedCacheMemo.set(metaPath, {
              mtimeMs: freshStat.mtimeMs,
              size: freshStat.size,
              embedDim,
              meta,
              aligned,
              cachedByPath,
            });
          }
        }
      }
    } catch {
      meta = null;
    } finally {
      if (metaHandle) await metaHandle.close().catch(noopNull);
    }
  }

  // Fast-hit path: avoid creating 1000+ Map wrapper objects when every entry matches cleanly
  if (meta && aligned && cachedByPath) {
    let validCount = 0;
    let liveFileCount = 0;
    const stalePaths = [];
    const liveFiles = new Map();
    const orderedEntries = [];

    for (let i = 0; i < paths.length; i += 1) {
      const st = stats[i];
      if (!st || !st.isFile()) continue;
      liveFileCount += 1;
      const filePath = paths[i];
      const prev = cachedByPath.get(filePath);
      const subValid = prev && (!prev.subDirSig || computeSkillSubDirSig(filePath) === prev.subDirSig);
      if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size && subValid) {
        validCount += 1;
        if (stalePaths.length === 0) orderedEntries.push(prev);
      } else {
        stalePaths.push(filePath);
      }
      if (stalePaths.length > 0) {
        const root = metaByPath[i];
        liveFiles.set(filePath, {
          mtimeMs: st.mtimeMs,
          size: st.size,
          kind: root.kind || "skill",
          tier: root.tier,
          source: root.source,
        });
      }
    }

    if (stalePaths.length === 0 && validCount === meta.entries.length && liveFileCount === meta.entries.length) {
      return {
        hit: true,
        fastHitEntries: orderedEntries,
        stalePaths: [],
        liveFiles: null,
        cachedMap: cachedByPath,
        embeddings: aligned,
      };
    }

    // Slow incremental fallback: populate remaining liveFiles + validMap
    const validMap = new Map();
    for (let i = 0; i < paths.length; i += 1) {
      const st = stats[i];
      if (!st || !st.isFile()) continue;
      const filePath = paths[i];
      if (!liveFiles.has(filePath)) {
        const root = metaByPath[i];
        liveFiles.set(filePath, {
          mtimeMs: st.mtimeMs,
          size: st.size,
          kind: root.kind || "skill",
          tier: root.tier,
          source: root.source,
        });
      }
      const prev = cachedByPath.get(filePath);
      const subValid = prev && (!prev.subDirSig || computeSkillSubDirSig(filePath) === prev.subDirSig);
      if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size && subValid) {
        validMap.set(filePath, prev);
      }
    }
    return {
      hit: false,
      stalePaths,
      liveFiles,
      cachedMap: validMap,
      embeddings: aligned,
    };
  }

  const liveFiles = new Map();
  const stalePaths = [];
  for (let i = 0; i < paths.length; i += 1) {
    const st = stats[i];
    if (!st || !st.isFile()) continue;
    const filePath = paths[i];
    const root = metaByPath[i];
    liveFiles.set(filePath, {
      mtimeMs: st.mtimeMs,
      size: st.size,
      kind: root.kind || "skill",
      tier: root.tier,
      source: root.source,
    });
    stalePaths.push(filePath);
  }
  return {
    hit: false,
    stalePaths,
    liveFiles,
    cachedMap: new Map(),
    embeddings: null,
  };
}

export function loadValidatedCache(cacheDir, roots, opts = {}) {
  const embedDim = opts.embedDim || 256;
  const metaPath = path.join(cacheDir, META_FILENAME);
  const binPath = path.join(cacheDir, BIN_FILENAME);

  const liveFiles = listCandidateFiles(roots);
  const emptyResult = {
    hit: false,
    stalePaths: Array.from(liveFiles.keys()),
    liveFiles,
    cachedMap: new Map(),
    embeddings: null,
  };

  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    return emptyResult;
  }

  let meta;
  let binBuf;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    binBuf = fs.readFileSync(binPath);
  } catch {
    return emptyResult;
  }

  if (
    !meta ||
    meta.version !== CACHE_VERSION ||
    meta.embedDim !== embedDim ||
    !Array.isArray(meta.entries)
  ) {
    return emptyResult;
  }

  const expectedBytes = meta.entries.length * embedDim * 4;
  if (binBuf.byteLength < expectedBytes) {
    return emptyResult;
  }

  let aligned;
  if (binBuf.byteOffset % 4 === 0) {
    aligned = new Float32Array(
      binBuf.buffer,
      binBuf.byteOffset,
      meta.entries.length * embedDim
    );
  } else {
    const copyBuf = new Uint8Array(expectedBytes);
    copyBuf.set(binBuf.subarray(0, expectedBytes));
    aligned = new Float32Array(copyBuf.buffer);
  }

  const cachedByPath = new Map();
  for (let idx = 0; idx < meta.entries.length; idx += 1) {
    const rec = meta.entries[idx];
    if (!rec || !rec.path) continue;
    rec.embedIndex = idx;
    cachedByPath.set(rec.path, rec);
  }

  const stalePaths = [];
  const validMap = new Map();
  let deletedCount = 0;

  for (const [filePath, statInfo] of liveFiles.entries()) {
    const prev = cachedByPath.get(filePath);
    const subValid = prev && (!prev.subDirSig || computeSkillSubDirSig(filePath) === prev.subDirSig);
    if (prev && prev.mtimeMs === statInfo.mtimeMs && prev.size === statInfo.size && subValid) {
      validMap.set(filePath, prev);
    } else {
      stalePaths.push(filePath);
    }
  }

  if (validMap.size !== meta.entries.length) {
    for (let idx = 0; idx < meta.entries.length; idx += 1) {
      if (!liveFiles.has(meta.entries[idx].path)) deletedCount += 1;
    }
  }
  const hit = stalePaths.length === 0 && deletedCount === 0 && validMap.size === liveFiles.size;

  return {
    hit,
    stalePaths,
    liveFiles,
    cachedMap: validMap,
    embeddings: aligned,
  };
}

export function saveBinaryCache(cacheDir, entries, embeddingsBuffer, embedDim = 256) {
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const metaPath = path.join(cacheDir, META_FILENAME);
    const binPath = path.join(cacheDir, BIN_FILENAME);
    const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
    const metaTmp = `${metaPath}.${suffix}.tmp`;
    const binTmp = `${binPath}.${suffix}.tmp`;

    const enriched = entries.map((entry) => {
      let mtimeMs = entry.mtimeMs;
      let size = entry.size;
      if (mtimeMs === undefined || size === undefined) {
        try {
          const st = fs.statSync(entry.path);
          mtimeMs = st.mtimeMs;
          size = st.size;
        } catch {
          mtimeMs = 0;
          size = 0;
        }
      }
      const subDirSig = entry.kind === "skill" ? computeSkillSubDirSig(entry.path) : 0;
      return subDirSig > 0 ? { ...entry, mtimeMs, size, subDirSig } : { ...entry, mtimeMs, size };
    });

    const metaPayload = JSON.stringify({
      version: CACHE_VERSION,
      embedDim,
      savedAt: Date.now(),
      entries: enriched,
    });

    const rawBytes = Buffer.from(
      embeddingsBuffer.buffer,
      embeddingsBuffer.byteOffset,
      embeddingsBuffer.byteLength
    );

    fs.writeFileSync(binTmp, rawBytes);
    fs.writeFileSync(metaTmp, metaPayload, "utf8");
    fs.renameSync(binTmp, binPath);
    fs.renameSync(metaTmp, metaPath);
    decodedCacheMemo.delete(metaPath);
  } catch {
    // Best-effort cache write
  }
}
