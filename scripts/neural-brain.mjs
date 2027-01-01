/**
 * Zero-dependency pure-JS V7 Residual Wide-and-Deep Neural Decision Engine (Float32Array).
 * Implements 256-dim multi-field char-ngram/word/bigram semantic embeddings,
 * phrase-level negative-trigger scoring, 40-dim & 16-dim rich cognitive extractors,
 * a Residual Skip-Connection LeakyReLU Backbone (40 -> 96 -> 64 + skip 40->64)
 * with 4 heads (Intent, Topology, Execution Gear, & Candidate Re-Ranker),
 * and a 2-hop bidirectional Skill Synergy Graph.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EMBED_DIM = 256;
export const DEMAND_DIM = 40;
export const CANDIDATE_DIM = 16;

export const INTENT_LABELS = [
  "DIRECT_EXECUTE",
  "PROACTIVE_CRAFT_ELEVATION",
  "CLARIFY_FIRST",
  "REMOTE_GAP_FIRST",
];

export const TOPOLOGY_LABELS = [
  "SOLO_SEQUENTIAL",
  "PARALLEL_SUBAGENTS",
  "STAGED_WORKFLOW",
];

export const GEAR_LABELS = [
  "FAST_TRACK",
  "CRAFT_OR_RISK",
  "DEEP_ORCHESTRATED",
  "PLAN_ONLY",
];

const NEG_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "when", "does", "not", "use",
  "only", "when", "where", "any", "are", "is", "in", "on", "to", "of", "or", "a", "an",
  "general", "generic", "application", "applications", "apps", "app", "web", "project",
  "projects", "work", "tasks", "task", "testing", "involve", "involving",
]);

function fnv1a(str, seed = 2166136261) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function addHashedFeature(vec, key, weight) {
  const h = fnv1a(key);
  const idx = h & (EMBED_DIM - 1);
  const sign = (fnv1a(key, 0x9e3779b9) & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

function l2Normalize(vec) {
  let normSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const v = Number.isFinite(vec[i]) ? vec[i] : 0;
    vec[i] = v;
    normSq += v * v;
  }
  if (normSq <= 1e-12) return vec;
  const inv = 1 / Math.sqrt(normSq);
  for (let i = 0; i < vec.length; i += 1) vec[i] *= inv;
  return vec;
}

function accumulateTextInto(vec, text, fieldWeight = 1.0) {
  if (!text) return;
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9_+-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  // Sublinear TF cap per field prevents repetitive boilerplate (>3KB) from drowning rare deep-body signal
  const tokenCounts = new Map();
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const seen = (tokenCounts.get(tok) || 0) + 1;
    tokenCounts.set(tok, seen);
    if (seen > 3) continue;
    const tfScale = seen === 1 ? 1.0 : seen === 2 ? 0.5 : 0.25;
    const w = fieldWeight * tfScale;

    addHashedFeature(vec, `w:${tok}`, 0.75 * w);

    // Char 3-grams and 4-grams capture typos and morphology
    const padded = `^${tok}$`;
    for (let j = 0; j <= padded.length - 3; j += 1) {
      addHashedFeature(vec, `c3:${padded.slice(j, j + 3)}`, 0.7 * w);
      if (j <= padded.length - 4) {
        addHashedFeature(vec, `c4:${padded.slice(j, j + 4)}`, 0.4 * w);
      }
    }

    if (i + 1 < tokens.length) {
      addHashedFeature(vec, `b:${tok}_${tokens[i + 1]}`, 0.45 * w);
    }
  }
}

const EMBED_CACHE = new Map();

export function embedText(text) {
  const key = typeof text === "string" ? text : String(text || "");
  if (key.length <= 400 && EMBED_CACHE.has(key)) {
    return EMBED_CACHE.get(key);
  }
  const vec = new Float32Array(EMBED_DIM);
  accumulateTextInto(vec, key, 1.0);
  const out = l2Normalize(vec);
  if (key.length <= 400) {
    if (EMBED_CACHE.size >= 512) EMBED_CACHE.clear();
    EMBED_CACHE.set(key, out);
  }
  return out;
}

export function embedSkillMultiField(record) {
  const vec = new Float32Array(EMBED_DIM);
  accumulateTextInto(vec, (record.name || "").replace(/[-_]+/g, " "), 2.2);
  accumulateTextInto(vec, record.description || "", 2.0);
  accumulateTextInto(vec, (record.headings || []).join(" "), 1.4);
  accumulateTextInto(vec, record.bodySnippet || record.bodyText || "", 1.2);
  accumulateTextInto(vec, (record.refTopics || []).join(" ").replace(/[-_]+/g, " "), 0.8);
  return l2Normalize(vec);
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

export function computeNegativeTriggerPenalty(demandText, record) {
  const negClauses = record.negativeTriggers || [];
  if (negClauses.length === 0) return 0;

  const demandLower = (demandText || "").toLowerCase();
  const demandTokens = new Set(
    demandLower
      .replace(/[^a-z0-9_-]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 3)
  );
  if (demandTokens.size === 0) return 0;

  // Positive anchor tokens of the skill (name + description outside negative clauses)
  const posTokens = new Set(
    `${record.name || ""} ${record.description || ""}`
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !NEG_STOPWORDS.has(t))
  );

  let maxPenalty = 0;

  for (const clause of negClauses) {
    const clauseLower = clause.toLowerCase();
    // Skip negated-condition clauses ("does not involve X") if demand actually DOES involve X
    const hasNegatedRequirement = /\b(does\s+not|doesn't|not\s+involve|not\s+data-centric)\b/.test(clauseLower);
    const clauseTokens = clauseLower
      .replace(/[^a-z0-9_-]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !NEG_STOPWORDS.has(t));

    if (clauseTokens.length === 0) continue;

    if (hasNegatedRequirement) {
      // e.g. "not data-centric or does not involve visualizing/querying data from GCP sources"
      const requiredHits = clauseTokens.filter((t) => demandTokens.has(t)).length;
      if (requiredHits === 0) {
        maxPenalty = Math.max(maxPenalty, 0.45);
      }
      continue;
    }

    // Filter out tokens that are core positive identity of the skill itself unless multi-word non-positive phrase matches
    const distinctiveNegTokens = clauseTokens.filter((t) => !posTokens.has(t));
    const checkTokens = distinctiveNegTokens.length >= 2 ? distinctiveNegTokens : clauseTokens;
    const hits = checkTokens.filter((t) => demandTokens.has(t));
    const ratio = hits.length / checkTokens.length;

    if (hits.length >= 2 && ratio >= 0.45) {
      maxPenalty = Math.max(maxPenalty, Math.min(0.85, 0.35 + ratio * 0.4));
    }
  }

  return Math.round(maxPenalty * 1000) / 1000;
}

export function extractDemandFeatures(input = {}) {
  const vec = new Float32Array(DEMAND_DIM);
  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

  vec[0] = clamp01(input.fogDensity);
  vec[1] = clamp01(input.craftDensity);
  vec[2] = clamp01(input.bugDensity);
  vec[3] = clamp01(input.urgencyDensity);

  vec[4] = clamp01(input.authSecurityRisk);
  vec[5] = clamp01(input.paymentBillingRisk);
  vec[6] = clamp01(input.dbDataLossRisk);
  vec[7] = clamp01(input.prodDeployRisk);

  vec[8] = clamp01(input.webUiSurface);
  vec[9] = clamp01(input.backendApiSurface);
  vec[10] = clamp01(input.archRefactorSurface);
  vec[11] = clamp01(input.mobileSurface);

  vec[12] = clamp01(input.domainTokenCountNorm);
  vec[13] = clamp01(input.typoRatio);
  vec[14] = clamp01(input.workspaceTagCountNorm);
  vec[15] = clamp01(input.hasRepoMarkers);

  vec[16] = clamp01(input.top1NeuralSim);
  vec[17] = clamp01(input.top1LexicalNorm);
  vec[18] = clamp01(input.top2Margin);
  vec[19] = clamp01(input.anchorCoverageMin);
  vec[20] = clamp01(input.gapFacetRatio);
  vec[21] = clamp01(input.negativeTriggerHitRate);

  vec[22] = clamp01(input.matchedRulesNorm);
  vec[23] = clamp01(input.matchedAgentsNorm);
  vec[24] = input.remoteEnabled ? 1 : 0;
  vec[25] = input.remoteRateLimited ? 1 : 0;

  const mp = input.modelProfile || "balanced";
  vec[26] = mp === "compact" ? 1 : 0;
  vec[27] = mp === "balanced" ? 1 : 0;
  vec[28] = mp === "reasoning" ? 1 : 0;
  vec[29] = input.hasShell !== false ? 1 : 0;
  vec[30] = input.hasSubagents ? 1 : 0;
  vec[31] = input.hasMarketplace ? 1 : 0;

  // V7 Extended Cognitive & Architectural Features [32..39]
  vec[32] = clamp01(input.protectedInvariantsNorm);
  vec[33] = clamp01(input.panicScopeLock);
  vec[34] = clamp01(input.mediaPipelineDensity);
  vec[35] = clamp01(input.vibeReferenceCountNorm);
  vec[36] = clamp01(input.complexityScoreNorm);
  vec[37] = clamp01(input.activeClusterCountNorm);
  vec[38] = clamp01(input.facetCountNorm);
  vec[39] = clamp01(input.irreversibleDoorRisk);

  return vec;
}

export function extractCandidateFeatures(input = {}) {
  const vec = new Float32Array(CANDIDATE_DIM);
  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

  vec[0] = clamp01(input.neuralCosineSim);
  vec[1] = clamp01(input.lexicalScoreNorm);
  vec[2] = clamp01(input.anchorCoverage);
  vec[3] = clamp01(input.tierReliability);
  vec[4] = clamp01(input.workspaceTagMatch);
  vec[5] = clamp01(input.crossRefSynergyNorm);
  vec[6] = clamp01(input.negativeTriggerPenalty);
  vec[7] = clamp01(input.foreignPlatformPenalty);
  vec[8] = clamp01(input.qualityNorm);
  vec[9] = clamp01(input.safetyWeight);
  vec[10] = clamp01(input.isUncoveredFacet);
  vec[11] = clamp01(input.isRemoteOrigin);

  // V7 Extended Candidate Contextual Features [12..15]
  vec[12] = clamp01(input.synergyPairMatchNorm);
  vec[13] = clamp01(input.protectedConflictPenalty);
  vec[14] = clamp01(input.specClashRelevance);
  vec[15] = clamp01(input.phasePriorityNorm);

  return vec;
}

function fitInputDim(vec, targetDim) {
  if (!vec) return new Float32Array(targetDim);
  if (vec.length === targetDim) return vec;
  const out = new Float32Array(targetDim);
  const lim = Math.min(vec.length, targetDim);
  for (let i = 0; i < lim; i += 1) {
    out[i] = Number.isFinite(vec[i]) ? vec[i] : 0;
  }
  return out;
}

function linearLayer(input, weightsFlat, bias, outDim, activation = "none") {
  const inDim = input.length;
  const out = new Float32Array(outDim);
  const leaky = activation === "leaky";
  const relu = activation === "relu" || activation === true;
  for (let o = 0; o < outDim; o += 1) {
    let sum = bias[o];
    const rowOffset = o * inDim;
    for (let i = 0; i < inDim; i += 1) {
      sum += input[i] * weightsFlat[rowOffset + i];
    }
    if (leaky) out[o] = sum < 0 ? 0.05 * sum : sum;
    else if (relu) out[o] = sum < 0 ? 0 : sum;
    else out[o] = sum;
  }
  return out;
}

function residualSkipLayer(hPrev, xRaw, wFlat, skipWFlat, bias, outDim) {
  const hInDim = hPrev.length;
  const xInDim = xRaw.length;
  const out = new Float32Array(outDim);
  for (let o = 0; o < outDim; o += 1) {
    let sum = bias[o];
    const hOff = o * hInDim;
    for (let i = 0; i < hInDim; i += 1) sum += hPrev[i] * wFlat[hOff + i];
    const xOff = o * xInDim;
    for (let i = 0; i < xInDim; i += 1) sum += xRaw[i] * skipWFlat[xOff + i];
    out[o] = sum < 0 ? 0.05 * sum : sum;
  }
  return out;
}

function softmax(logits) {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i += 1) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const exps = new Float32Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const e = Math.exp(logits[i] - maxVal);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < exps.length; i += 1) {
    exps[i] /= sum || 1;
  }
  return exps;
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

export function getDefaultWeightsPath() {
  return path.join(
    path.dirname(path.dirname(fileURLToPath(import.meta.url))),
    "data",
    "brain-weights.json"
  );
}

function packWeightsFloat32(raw) {
  if (!raw || typeof raw !== "object") return null;
  const toValidF32 = (a, expectedLen) => {
    if (!a || typeof a.length !== "number" || a.length !== expectedLen) return null;
    const out = new Float32Array(expectedLen);
    for (let i = 0; i < expectedLen; i += 1) {
      const v = a[i];
      if (!Number.isFinite(v)) return null;
      out[i] = v;
    }
    return out;
  };

  // Support V7 Residual Architecture (version >= 7) cleanly with fallback to V3 shapes
  if (raw.version >= 7 && raw.backbone?.skipW) {
    const h1 = 96;
    const h2 = 64;
    const c1 = 32;
    const c2 = 16;
    const dIn = raw.demandDim || DEMAND_DIM;
    const cIn = raw.candidateDim || CANDIDATE_DIM;

    const w1 = toValidF32(raw.backbone.w1, h1 * dIn);
    const b1 = toValidF32(raw.backbone.b1, h1);
    const w2 = toValidF32(raw.backbone.w2, h2 * h1);
    const b2 = toValidF32(raw.backbone.b2, h2);
    const skipW = toValidF32(raw.backbone.skipW, h2 * dIn);
    const iw = toValidF32(raw.intentHead?.w, INTENT_LABELS.length * h2);
    const ib = toValidF32(raw.intentHead?.b, INTENT_LABELS.length);
    const tw = toValidF32(raw.topologyHead?.w, TOPOLOGY_LABELS.length * h2);
    const tb = toValidF32(raw.topologyHead?.b, TOPOLOGY_LABELS.length);
    const gw = toValidF32(raw.gearHead?.w, GEAR_LABELS.length * h2);
    const gb = toValidF32(raw.gearHead?.b, GEAR_LABELS.length);

    const cw1 = toValidF32(raw.candidateHead?.w1, c1 * cIn);
    const cb1 = toValidF32(raw.candidateHead?.b1, c1);
    const cw2 = toValidF32(raw.candidateHead?.w2, c2 * c1);
    const cb2 = toValidF32(raw.candidateHead?.b2, c2);
    const cSkip = toValidF32(raw.candidateHead?.skipW, c2 * cIn);
    const cw3 = toValidF32(raw.candidateHead?.w3, c2);
    const cb3 = toValidF32(raw.candidateHead?.b3, 1);

    if (!w1 || !b1 || !w2 || !b2 || !skipW || !iw || !ib || !tw || !tb || !gw || !gb || !cw1 || !cb1 || !cw2 || !cb2 || !cSkip || !cw3 || !cb3) {
      return null;
    }

    return {
      ...raw,
      isV7: true,
      demandDim: dIn,
      candidateDim: cIn,
      h1,
      h2,
      c1,
      c2,
      backbone: { w1, b1, w2, b2, skipW },
      intentHead: { w: iw, b: ib },
      topologyHead: { w: tw, b: tb },
      gearHead: { w: gw, b: gb },
      candidateHead: { w1: cw1, b1: cb1, w2: cw2, b2: cb2, skipW: cSkip, w3: cw3, b3: cb3 },
    };
  }

  // Legacy V3 MLP support (32->64->32 + 12->16->1)
  const w1 = toValidF32(raw.backbone?.w1, 64 * 32);
  const b1 = toValidF32(raw.backbone?.b1, 64);
  const w2 = toValidF32(raw.backbone?.w2, 32 * 64);
  const b2 = toValidF32(raw.backbone?.b2, 32);
  const iw = toValidF32(raw.intentHead?.w, INTENT_LABELS.length * 32);
  const ib = toValidF32(raw.intentHead?.b, INTENT_LABELS.length);
  const tw = toValidF32(raw.topologyHead?.w, TOPOLOGY_LABELS.length * 32);
  const tb = toValidF32(raw.topologyHead?.b, TOPOLOGY_LABELS.length);
  const cw1 = toValidF32(raw.candidateHead?.w1, 16 * 12);
  const cb1 = toValidF32(raw.candidateHead?.b1, 16);
  const cw2 = toValidF32(raw.candidateHead?.w2, 16);
  const cb2 = toValidF32(raw.candidateHead?.b2, 1);

  if (!w1 || !b1 || !w2 || !b2 || !iw || !ib || !tw || !tb || !cw1 || !cb1 || !cw2 || !cb2) {
    return null;
  }

  return {
    ...raw,
    isV7: false,
    demandDim: 32,
    candidateDim: 12,
    backbone: { w1, b1, w2, b2 },
    intentHead: { w: iw, b: ib },
    topologyHead: { w: tw, b: tb },
    candidateHead: { w1: cw1, b1: cb1, w2: cw2, b2: cb2 },
  };
}

export const SYNERGY_PAIRS = new Map([
  ["impeccable|shadcn", 4.5],
  ["shadcn|gsap", 4.0],
  ["unslop|gsap", 4.0],
  ["unslop|impeccable", 3.5],
  ["frontend-design-direction|shadcn", 4.0],
  ["frontend-design-direction|unslop", 3.5],
  ["react-view-transitions|composition-patterns", 4.5],
  ["react-patterns|composition-patterns", 3.5],
  ["react-patterns|react-performance", 4.0],
  ["react-performance|web-design-guidelines", 3.5],
  ["dimensional-drawing|gsap", 4.0],
  ["liquid-glass|motion-foundations", 3.5],
  ["threejs|glsl-studies", 4.5],
  ["threejs|pixelcore", 3.0],
  ["ffmpeg-skill|audio-ducking", 5.0],
  ["audio-ducking|beat-sync", 4.5],
  ["remotion-best-practices|music-bed", 4.0],
  ["remotion-best-practices|motion-graphics", 4.0],
  ["ffmpeg-skill|camera-motion", 3.5],
  ["beat-sync|camera-motion", 3.5],
  ["database-migrations|accidental-data-loss-prevention", 5.0],
  ["database-migrations|postgres-patterns", 4.0],
  ["api-design|backend-patterns", 4.0],
  ["api-design|security-review", 3.5],
  ["backend-patterns|security-review", 3.5],
  ["security-review|web-perimeter-owasp-2025-audit", 4.5],
  ["systematic-debugging|tdd", 3.5],
  ["systematic-debugging|diagnosing-bugs", 4.0],
  ["tdd|verification-before-completion", 3.5],
  ["writing-plans|subagent-driven-development", 4.0],
  ["codebase-design|writing-plans", 3.5],
  ["e2e-testing|verification-before-completion", 4.0],
]);

// Build bidirectional synergy adjacency map for 1-hop + 2-hop graph activation
const SYNERGY_ADJ = new Map();
for (const [pairKey, weight] of SYNERGY_PAIRS.entries()) {
  const [a, b] = pairKey.split("|");
  if (!SYNERGY_ADJ.has(a)) SYNERGY_ADJ.set(a, []);
  if (!SYNERGY_ADJ.has(b)) SYNERGY_ADJ.set(b, []);
  SYNERGY_ADJ.get(a).push([b, weight]);
  SYNERGY_ADJ.get(b).push([a, weight]);
}

export function getCandidateSynergyPotential(candidateName = "") {
  const edges = SYNERGY_ADJ.get((candidateName || "").toLowerCase());
  if (!edges || edges.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < edges.length; i += 1) total += edges[i][1];
  return total;
}

export function computeTeamSynergyBoost(selectedSkills = [], candidateName = "", opts = {}) {
  const cLower = (candidateName || "").toLowerCase();
  const cAdj = SYNERGY_ADJ.get(cLower);
  if (!cAdj || selectedSkills.length === 0) return 0;

  const selectedSet = new Set();
  for (let i = 0; i < selectedSkills.length; i += 1) {
    selectedSet.add((selectedSkills[i].nameLower || selectedSkills[i].name || "").toLowerCase());
  }

  let boost = 0;
  for (let i = 0; i < cAdj.length; i += 1) {
    const [nbr, w] = cAdj[i];
    if (selectedSet.has(nbr)) {
      boost += w;
    } else if (opts.twoHop !== false) {
      // 2-hop transitive graph walk through shared ecosystem bridge skills
      const bridgeAdj = SYNERGY_ADJ.get(nbr);
      if (bridgeAdj) {
        for (let b = 0; b < bridgeAdj.length; b += 1) {
          if (selectedSet.has(bridgeAdj[b][0])) {
            boost += Math.min(w, bridgeAdj[b][1]) * 0.25;
            break;
          }
        }
      }
    }
  }
  return Math.round(boost * 100) / 100;
}

export class NeuralBrain {
  constructor(weightsObj = null) {
    this.weights = packWeightsFloat32(weightsObj || NeuralBrain.loadWeightsFromDisk());
  }

  static loadWeightsFromDisk(weightsPath = getDefaultWeightsPath()) {
    if (fs.existsSync(weightsPath)) {
      try {
        return JSON.parse(fs.readFileSync(weightsPath, "utf8"));
      } catch {
        // Fall through to deterministic fallback weights
      }
    }
    return null;
  }

  _backbone(demandVec) {
    if (!this.weights) return null;
    const x = fitInputDim(demandVec, this.weights.demandDim);
    if (this.weights.isV7) {
      const { w1, b1, w2, b2, skipW } = this.weights.backbone;
      const h1 = linearLayer(x, w1, b1, this.weights.h1, "leaky");
      return residualSkipLayer(h1, x, w2, skipW, b2, this.weights.h2);
    }
    const { w1, b1, w2, b2 } = this.weights.backbone;
    const h1 = linearLayer(x, w1, b1, 64, "relu");
    return linearLayer(h1, w2, b2, 32, "relu");
  }

  predictIntent(demandVec) {
    const h2 = this._backbone(demandVec);
    if (!h2 || !this.weights?.intentHead) {
      return {
        label: "DIRECT_EXECUTE",
        probs: { DIRECT_EXECUTE: 1, PROACTIVE_CRAFT_ELEVATION: 0, CLARIFY_FIRST: 0, REMOTE_GAP_FIRST: 0 },
        confidence: 0.5,
        margin: 0.5,
        lowConfidence: false,
      };
    }
    const { w, b } = this.weights.intentHead;
    const logits = linearLayer(h2, w, b, INTENT_LABELS.length, "none");
    const probsArr = softmax(logits);
    const ranked = INTENT_LABELS.map((label, idx) => ({ label, prob: probsArr[idx] })).sort(
      (a, b) => b.prob - a.prob
    );
    const probs = {};
    INTENT_LABELS.forEach((lbl, idx) => {
      probs[lbl] = Math.round(probsArr[idx] * 1000) / 1000;
    });
    const margin = Math.round((ranked[0].prob - ranked[1].prob) * 1000) / 1000;
    return {
      label: ranked[0].label,
      probs,
      confidence: Math.round(ranked[0].prob * 1000) / 1000,
      margin,
      lowConfidence: margin < 0.2,
    };
  }

  predictTopology(demandVec) {
    const h2 = this._backbone(demandVec);
    if (!h2 || !this.weights?.topologyHead) {
      return { label: "SOLO_SEQUENTIAL", probs: { SOLO_SEQUENTIAL: 1, PARALLEL_SUBAGENTS: 0, STAGED_WORKFLOW: 0 } };
    }
    const { w, b } = this.weights.topologyHead;
    const logits = linearLayer(h2, w, b, TOPOLOGY_LABELS.length, "none");
    const probsArr = softmax(logits);
    let bestIdx = 0;
    const probs = {};
    for (let i = 0; i < TOPOLOGY_LABELS.length; i += 1) {
      probs[TOPOLOGY_LABELS[i]] = Math.round(probsArr[i] * 1000) / 1000;
      if (probsArr[i] > probsArr[bestIdx]) bestIdx = i;
    }
    return { label: TOPOLOGY_LABELS[bestIdx], probs };
  }

  predictExecutionGear(demandVec) {
    const h2 = this._backbone(demandVec);
    if (!h2 || !this.weights?.gearHead) {
      return {
        label: "FAST_TRACK",
        probs: { FAST_TRACK: 1, CRAFT_OR_RISK: 0, DEEP_ORCHESTRATED: 0, PLAN_ONLY: 0 },
        confidence: 0.5,
        margin: 0.5,
      };
    }
    const { w, b } = this.weights.gearHead;
    const logits = linearLayer(h2, w, b, GEAR_LABELS.length, "none");
    const probsArr = softmax(logits);
    const ranked = GEAR_LABELS.map((label, idx) => ({ label, prob: probsArr[idx] })).sort(
      (a, b) => b.prob - a.prob
    );
    const probs = {};
    GEAR_LABELS.forEach((lbl, idx) => {
      probs[lbl] = Math.round(probsArr[idx] * 1000) / 1000;
    });
    return {
      label: ranked[0].label,
      probs,
      confidence: Math.round(ranked[0].prob * 1000) / 1000,
      margin: Math.round((ranked[0].prob - ranked[1].prob) * 1000) / 1000,
    };
  }

  scoreCandidate(candVecRaw) {
    const safety = candVecRaw[9] ?? 1;
    if (safety <= 0) return 0;
    const x = fitInputDim(candVecRaw, this.weights?.candidateDim || 12);
    if (!this.weights?.candidateHead) {
      const linear =
        x[0] * 0.35 +
        x[1] * 0.25 +
        x[2] * 0.15 +
        x[3] * 0.1 +
        (x[12] || 0) * 0.15 +
        (x[14] || 0) * 0.1 -
        x[6] * 0.5 -
        x[7] * 0.4 -
        (x[13] || 0) * 0.35;
      return sigmoid(linear * 3);
    }
    if (this.weights.isV7) {
      const { w1, b1, w2, b2, skipW, w3, b3 } = this.weights.candidateHead;
      const c1 = linearLayer(x, w1, b1, this.weights.c1, "leaky");
      const c2 = residualSkipLayer(c1, x, w2, skipW, b2, this.weights.c2);
      const out = linearLayer(c2, w3, b3, 1, "none");
      return sigmoid(out[0]) * (safety <= 0 ? 0 : 1);
    }
    const { w1, b1, w2, b2 } = this.weights.candidateHead;
    const h1 = linearLayer(x, w1, b1, 16, "relu");
    const out = linearLayer(h1, w2, b2, 1, "none");
    return sigmoid(out[0]) * (safety <= 0 ? 0 : 1);
  }

  runQualityCritic({ core = [], intentPrediction, demandSignals = {} }) {
    const warnings = [];
    const requiredGates = [];
    const coreNames = new Set(core.map((c) => c.name.toLowerCase()));

    if (intentPrediction?.lowConfidence) {
      warnings.push(
        `Low intent confidence margin (${intentPrediction.margin}); confirm goal with user before irreversible actions.`
      );
    }

    const highRisk =
      (demandSignals.authSecurityRisk || 0) >= 0.5 ||
      (demandSignals.paymentBillingRisk || 0) >= 0.5 ||
      (demandSignals.dbDataLossRisk || 0) >= 0.5;

    if (
      highRisk &&
      !coreNames.has("security-review") &&
      !coreNames.has("production-audit") &&
      !coreNames.has("accidental-data-loss-prevention")
    ) {
      requiredGates.push("security-review");
      warnings.push("Risk surface detected (auth/payment/DB) without a security/audit gate in Core.");
    }

    if (
      (demandSignals.prodDeployRisk || 0) >= 0.5 &&
      !coreNames.has("verification-before-completion") &&
      !coreNames.has("production-audit")
    ) {
      requiredGates.push("verification-before-completion");
    }

    if (
      (demandSignals.bugDensity || 0) >= 0.65 &&
      !coreNames.has("systematic-debugging") &&
      !coreNames.has("diagnosing-bugs")
    ) {
      warnings.push("High bug/crash density detected without systematic-debugging in Core.");
    }

    if (
      (demandSignals.dbDataLossRisk || 0) >= 0.7 &&
      !coreNames.has("database-migrations") &&
      !coreNames.has("accidental-data-loss-prevention") &&
      !coreNames.has("postgres-patterns")
    ) {
      warnings.push("High schema/data-loss risk detected without database safety skill in Core.");
    }

    return { warnings, requiredGates };
  }
}
