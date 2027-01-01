#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CANDIDATE_DIM,
  DEMAND_DIM,
  GEAR_LABELS,
  INTENT_LABELS,
  TOPOLOGY_LABELS,
  extractDemandFeatures,
  getDefaultWeightsPath,
} from "./neural-brain.mjs";

const H1_DIM = 96;
const H2_DIM = 64;
const C1_DIM = 32;
const C2_DIM = 16;
const LEAKY_SLOPE = 0.05;
const LABEL_SMOOTH = 0.03;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.dirname(__dirname);
const DEFAULT_CORPUS_PATH = path.join(SKILL_DIR, "data", "training-scenarios.json");
const DEFAULT_OUTCOMES_PATH = path.join(SKILL_DIR, ".cache", "outcomes.jsonl");

/**
 * Mulberry32 deterministic PRNG so training splits and weight init are reproducible.
 */
function createRng(seed = 133742) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function softmax(logits) {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i += 1) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const probs = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const e = Math.exp(logits[i] - maxVal);
    probs[i] = e;
    sum += e;
  }
  for (let i = 0; i < probs.length; i += 1) probs[i] /= sum || 1;
  return probs;
}

function heInit(size, fanIn, rng) {
  const scale = Math.sqrt(2 / Math.max(1, fanIn));
  const arr = new Float64Array(size);
  for (let i = 0; i < size; i += 1) {
    // Box-Muller approximate normal via sum of 6 uniforms centered at 0
    let s = 0;
    for (let k = 0; k < 6; k += 1) s += rng();
    arr[i] = ((s - 3) / Math.sqrt(0.5)) * scale;
  }
  return arr;
}

function xavierInit(size, fanIn, fanOut, rng) {
  const limit = Math.sqrt(6 / Math.max(1, fanIn + fanOut));
  const arr = new Float64Array(size);
  for (let i = 0; i < size; i += 1) {
    arr[i] = (rng() * 2 - 1) * limit;
  }
  return arr;
}

function initWeights(rng) {
  return {
    backbone: {
      w1: heInit(H1_DIM * DEMAND_DIM, DEMAND_DIM, rng),
      b1: new Float64Array(H1_DIM),
      w2: heInit(H2_DIM * H1_DIM, H1_DIM, rng),
      b2: new Float64Array(H2_DIM),
      skipW: xavierInit(H2_DIM * DEMAND_DIM, DEMAND_DIM, H2_DIM, rng),
    },
    intentHead: {
      w: xavierInit(INTENT_LABELS.length * H2_DIM, H2_DIM, INTENT_LABELS.length, rng),
      b: new Float64Array(INTENT_LABELS.length),
    },
    topologyHead: {
      w: xavierInit(TOPOLOGY_LABELS.length * H2_DIM, H2_DIM, TOPOLOGY_LABELS.length, rng),
      b: new Float64Array(TOPOLOGY_LABELS.length),
    },
    gearHead: {
      w: xavierInit(GEAR_LABELS.length * H2_DIM, H2_DIM, GEAR_LABELS.length, rng),
      b: new Float64Array(GEAR_LABELS.length),
    },
    candidateHead: {
      w1: heInit(C1_DIM * CANDIDATE_DIM, CANDIDATE_DIM, rng),
      b1: new Float64Array(C1_DIM),
      w2: heInit(C2_DIM * C1_DIM, C1_DIM, rng),
      b2: new Float64Array(C2_DIM),
      skipW: xavierInit(C2_DIM * CANDIDATE_DIM, CANDIDATE_DIM, C2_DIM, rng),
      w3: xavierInit(1 * C2_DIM, C2_DIM, 1, rng),
      b3: new Float64Array(1),
    },
  };
}

class AdamOptimizer {
  constructor(weights, lr = 0.01, l2 = 1e-4) {
    this.lr = lr;
    this.l2 = l2;
    this.beta1 = 0.9;
    this.beta2 = 0.999;
    this.eps = 1e-8;
    this.stepCount = 0;
    this.slots = [];
    this.grads = {};

    const register = (groupName, paramMap) => {
      this.grads[groupName] = {};
      for (const [key, arr] of Object.entries(paramMap)) {
        const g = new Float64Array(arr.length);
        const m = new Float64Array(arr.length);
        const v = new Float64Array(arr.length);
        const isBias = key.startsWith("b");
        this.grads[groupName][key] = g;
        this.slots.push({ arr, g, m, v, isBias });
      }
    };

    register("backbone", weights.backbone);
    register("intentHead", weights.intentHead);
    register("topologyHead", weights.topologyHead);
    register("gearHead", weights.gearHead);
    register("candidateHead", weights.candidateHead);
  }

  zeroGrad() {
    for (const s of this.slots) {
      s.g.fill(0);
    }
  }

  step(batchSize = 1, lrOverride = null) {
    this.stepCount += 1;
    const invBatch = 1 / Math.max(1, batchSize);
    const activeLr = lrOverride !== null ? lrOverride : this.lr;
    const b1Pow = 1 - Math.pow(this.beta1, this.stepCount);
    const b2Pow = 1 - Math.pow(this.beta2, this.stepCount);

    // Compute global L2 gradient norm for explosion protection during noisy online updates
    let normSq = 0;
    for (const s of this.slots) {
      const { g } = s;
      for (let i = 0; i < g.length; i += 1) {
        const scaled = g[i] * invBatch;
        normSq += scaled * scaled;
      }
    }
    const maxNorm = 5.0;
    const gradNorm = Math.sqrt(normSq);
    const clipScale = gradNorm > maxNorm ? maxNorm / gradNorm : 1.0;

    for (const s of this.slots) {
      const { arr, g, m, v, isBias } = s;
      for (let i = 0; i < arr.length; i += 1) {
        let grad = g[i] * invBatch * clipScale;
        if (!isBias && this.l2 > 0) grad += this.l2 * arr[i];
        m[i] = this.beta1 * m[i] + (1 - this.beta1) * grad;
        v[i] = this.beta2 * v[i] + (1 - this.beta2) * grad * grad;
        const mHat = m[i] / b1Pow;
        const vHat = v[i] / b2Pow;
        arr[i] -= (activeLr * mHat) / (Math.sqrt(vHat) + this.eps);
      }
    }
  }
}

function inferArchetypeGear(arch) {
  if (arch.gear) return arch.gear;
  const f = arch.features || {};
  if ((f.complexityScoreNorm || 0) >= 0.5 || (f.activeClusterCountNorm || 0) >= 0.6) return "DEEP_ORCHESTRATED";
  if (
    arch.intent === "PROACTIVE_CRAFT_ELEVATION" ||
    arch.intent === "CLARIFY_FIRST" ||
    (f.authSecurityRisk || 0) >= 0.45 ||
    (f.paymentBillingRisk || 0) >= 0.45 ||
    (f.dbDataLossRisk || 0) >= 0.45 ||
    (f.fogDensity || 0) >= 0.4
  ) {
    return "CRAFT_OR_RISK";
  }
  return "FAST_TRACK";
}

function buildAugmentedDataset(corpus, outcomes = [], rng) {
  const archetypes = corpus.archetypes || [];
  const profiles = ["compact", "balanced", "reasoning"];
  const hostConfigs = [
    { hasShell: true, hasSubagents: true, hasMarketplace: true },
    { hasShell: true, hasSubagents: false, hasMarketplace: true },
    { hasShell: false, hasSubagents: false, hasMarketplace: false },
  ];

  const intentIdxMap = new Map(INTENT_LABELS.map((l, i) => [l, i]));
  const topoIdxMap = new Map(TOPOLOGY_LABELS.map((l, i) => [l, i]));
  const gearIdxMap = new Map(GEAR_LABELS.map((l, i) => [l, i]));

  const demandTrain = [];
  const demandVal = [];

  for (const arch of archetypes) {
    const intentIdx = intentIdxMap.get(arch.intent) ?? 0;
    const topoIdx = topoIdxMap.get(arch.topology) ?? 0;
    const gearIdx = gearIdxMap.get(inferArchetypeGear(arch)) ?? 0;
    const variants = [];

    for (let copy = 0; copy < 48; copy += 1) {
      const mp = profiles[copy % profiles.length];
      const hc = hostConfigs[Math.floor(copy / profiles.length) % hostConfigs.length];
      const baseFeat = arch.features || {};
      const noisy = {
        protectedInvariantsNorm: baseFeat.protectedInvariantsNorm ?? 0,
        panicScopeLock: baseFeat.panicScopeLock ?? 0,
        mediaPipelineDensity: baseFeat.mediaPipelineDensity ?? (arch.id?.includes("media") ? 0.9 : 0),
        vibeReferenceCountNorm: baseFeat.vibeReferenceCountNorm ?? 0,
        complexityScoreNorm: baseFeat.complexityScoreNorm ?? (arch.topology === "STAGED_WORKFLOW" ? 0.4 : 0.15),
        activeClusterCountNorm: baseFeat.activeClusterCountNorm ?? (arch.topology === "STAGED_WORKFLOW" ? 0.45 : 0.2),
        facetCountNorm: baseFeat.facetCountNorm ?? 0.5,
        irreversibleDoorRisk: baseFeat.irreversibleDoorRisk ?? (baseFeat.dbDataLossRisk || 0),
      };
      for (const [k, val] of Object.entries(baseFeat)) {
        if (
          k === "hasRepoMarkers" ||
          k === "remoteEnabled" ||
          k === "remoteRateLimited" ||
          k === "panicScopeLock"
        ) {
          noisy[k] = val;
        } else {
          const jitter = (rng() - 0.5) * 0.1;
          noisy[k] = clamp01(val + jitter);
        }
      }
      noisy.modelProfile = mp;
      noisy.hasShell = hc.hasShell;
      noisy.hasSubagents = hc.hasSubagents;
      noisy.hasMarketplace = hc.hasMarketplace;

      variants.push({
        x: extractDemandFeatures(noisy),
        intentIdx,
        topoIdx,
        gearIdx,
        weight: 1,
      });
    }

    for (let i = variants.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [variants[i], variants[j]] = [variants[j], variants[i]];
    }
    const splitAt = Math.floor(variants.length * 0.8);
    demandTrain.push(...variants.slice(0, splitAt));
    demandVal.push(...variants.slice(splitAt));
  }

  for (const out of outcomes) {
    if (!Array.isArray(out.demandVec) || (out.demandVec.length !== DEMAND_DIM && out.demandVec.length !== 32)) continue;
    const intentIdx = intentIdxMap.get(out.intentLabel);
    const topoIdx = topoIdxMap.get(out.topologyLabel);
    if (intentIdx === undefined || topoIdx === undefined) continue;
    const gearIdx = gearIdxMap.get(out.gearLabel || "CRAFT_OR_RISK") ?? 1;
    const xPadded = new Float32Array(DEMAND_DIM);
    xPadded.set(out.demandVec);
    if (out.feedback === "good") {
      demandTrain.push({ x: xPadded, intentIdx, topoIdx, gearIdx, weight: 3, repel: false });
    } else if (out.feedback === "bad") {
      demandTrain.push({ x: xPadded, intentIdx, topoIdx, gearIdx, weight: 1.5, repel: true });
    }
  }

  const pairTrain = [];
  const pairVal = [];
  const templates = corpus.pairwiseTemplates || [];

  for (const tpl of templates) {
    const pairs = [];
    for (let copy = 0; copy < 60; copy += 1) {
      const jitterVec = (base) => {
        const out = new Float32Array(CANDIDATE_DIM);
        for (let d = 0; d < CANDIDATE_DIM; d += 1) {
          const val = d < base.length ? base[d] : d === 15 ? 0.5 : 0;
          if (d === 7 || d === 9 || d === 10 || d === 11) {
            out[d] = val;
          } else if (d === 6 || d === 13) {
            out[d] = val === 0 ? 0 : clamp01(val + (rng() - 0.5) * 0.08);
          } else {
            out[d] = clamp01(val + (rng() - 0.5) * 0.08);
          }
        }
        return out;
      };
      pairs.push({
        pos: jitterVec(tpl.pos),
        neg: jitterVec(tpl.neg),
      });
    }
    for (let i = pairs.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
    }
    const splitAt = Math.floor(pairs.length * 0.8);
    pairTrain.push(...pairs.slice(0, splitAt));
    pairVal.push(...pairs.slice(splitAt));
  }

  return { demandTrain, demandVal, pairTrain, pairVal };
}

function forwardDemand(x, weights) {
  const { w1, b1, w2, b2, skipW } = weights.backbone;
  const h1 = new Float64Array(H1_DIM);
  for (let o = 0; o < H1_DIM; o += 1) {
    let sum = b1[o];
    const off = o * DEMAND_DIM;
    for (let i = 0; i < DEMAND_DIM; i += 1) sum += x[i] * w1[off + i];
    h1[o] = sum > 0 ? sum : LEAKY_SLOPE * sum;
  }

  const h2 = new Float64Array(H2_DIM);
  for (let o = 0; o < H2_DIM; o += 1) {
    let sum = b2[o];
    const off = o * H1_DIM;
    for (let i = 0; i < H1_DIM; i += 1) sum += h1[i] * w2[off + i];
    const sOff = o * DEMAND_DIM;
    for (let i = 0; i < DEMAND_DIM; i += 1) sum += x[i] * skipW[sOff + i];
    h2[o] = sum > 0 ? sum : LEAKY_SLOPE * sum;
  }

  const evalHead = (head, nOut) => {
    const logits = new Float64Array(nOut);
    for (let o = 0; o < nOut; o += 1) {
      let sum = head.b[o];
      const off = o * H2_DIM;
      for (let i = 0; i < H2_DIM; i += 1) sum += h2[i] * head.w[off + i];
      logits[o] = sum;
    }
    return softmax(logits);
  };

  return {
    h1,
    h2,
    intentProbs: evalHead(weights.intentHead, INTENT_LABELS.length),
    topoProbs: evalHead(weights.topologyHead, TOPOLOGY_LABELS.length),
    gearProbs: evalHead(weights.gearHead, GEAR_LABELS.length),
  };
}

function backwardDemand(sample, cache, weights, grads) {
  const { x, intentIdx, topoIdx, gearIdx = 0, weight = 1, repel = false } = sample;
  const { h1, h2, intentProbs, topoProbs, gearProbs } = cache;
  const dH2 = new Float64Array(H2_DIM);

  const backHead = (probs, targetIdx, headW, headGrads, nOut, scale) => {
    const otherTarget = nOut > 1 ? 1 / (nOut - 1) : 0;
    const smoothOff = LABEL_SMOOTH / Math.max(1, nOut);
    for (let o = 0; o < nOut; o += 1) {
      const baseTarget = repel ? (o === targetIdx ? 0 : otherTarget) : o === targetIdx ? 1 - LABEL_SMOOTH + smoothOff : smoothOff;
      const dLogit = (probs[o] - baseTarget) * scale;
      headGrads.b[o] += dLogit;
      const off = o * H2_DIM;
      for (let i = 0; i < H2_DIM; i += 1) {
        headGrads.w[off + i] += dLogit * h2[i];
        dH2[i] += dLogit * headW[off + i];
      }
    }
  };

  backHead(intentProbs, intentIdx, weights.intentHead.w, grads.intentHead, INTENT_LABELS.length, weight);
  backHead(topoProbs, topoIdx, weights.topologyHead.w, grads.topologyHead, TOPOLOGY_LABELS.length, 0.85 * weight);
  backHead(gearProbs, gearIdx, weights.gearHead.w, grads.gearHead, GEAR_LABELS.length, 0.9 * weight);

  const dH1 = new Float64Array(H1_DIM);
  for (let o = 0; o < H2_DIM; o += 1) {
    const slope = h2[o] > 0 ? 1 : LEAKY_SLOPE;
    const dZ2 = dH2[o] * slope;
    grads.backbone.b2[o] += dZ2;
    const off = o * H1_DIM;
    for (let i = 0; i < H1_DIM; i += 1) {
      grads.backbone.w2[off + i] += dZ2 * h1[i];
      dH1[i] += dZ2 * weights.backbone.w2[off + i];
    }
    const sOff = o * DEMAND_DIM;
    for (let i = 0; i < DEMAND_DIM; i += 1) {
      grads.backbone.skipW[sOff + i] += dZ2 * x[i];
    }
  }

  for (let o = 0; o < H1_DIM; o += 1) {
    const slope = h1[o] > 0 ? 1 : LEAKY_SLOPE;
    const dZ1 = dH1[o] * slope;
    grads.backbone.b1[o] += dZ1;
    const off = o * DEMAND_DIM;
    for (let i = 0; i < DEMAND_DIM; i += 1) {
      grads.backbone.w1[off + i] += dZ1 * x[i];
    }
  }
}

function forwardCandidate(candVec, weights) {
  const { w1, b1, w2, b2, skipW, w3, b3 } = weights.candidateHead;
  const c1 = new Float64Array(C1_DIM);
  for (let o = 0; o < C1_DIM; o += 1) {
    let sum = b1[o];
    const off = o * CANDIDATE_DIM;
    for (let i = 0; i < CANDIDATE_DIM; i += 1) sum += candVec[i] * w1[off + i];
    c1[o] = sum > 0 ? sum : LEAKY_SLOPE * sum;
  }
  const c2 = new Float64Array(C2_DIM);
  for (let o = 0; o < C2_DIM; o += 1) {
    let sum = b2[o];
    const off = o * C1_DIM;
    for (let i = 0; i < C1_DIM; i += 1) sum += c1[i] * w2[off + i];
    const sOff = o * CANDIDATE_DIM;
    for (let i = 0; i < CANDIDATE_DIM; i += 1) sum += candVec[i] * skipW[sOff + i];
    c2[o] = sum > 0 ? sum : LEAKY_SLOPE * sum;
  }
  let logit = b3[0];
  for (let i = 0; i < C2_DIM; i += 1) logit += c2[i] * w3[i];
  const prob = sigmoid(logit) * (candVec[9] <= 0 ? 0 : 1);
  return { c1, c2, logit, prob };
}

function backwardCandidateSample(candVec, cache, dProb, weights, grads) {
  if (candVec[9] <= 0) return;
  const pSig = sigmoid(cache.logit);
  const dLogit = dProb * pSig * (1 - pSig);
  grads.candidateHead.b3[0] += dLogit;

  const dC2 = new Float64Array(C2_DIM);
  for (let i = 0; i < C2_DIM; i += 1) {
    grads.candidateHead.w3[i] += dLogit * cache.c2[i];
    dC2[i] = dLogit * weights.candidateHead.w3[i];
  }

  const dC1 = new Float64Array(C1_DIM);
  for (let o = 0; o < C2_DIM; o += 1) {
    const slope = cache.c2[o] > 0 ? 1 : LEAKY_SLOPE;
    const dZ2 = dC2[o] * slope;
    grads.candidateHead.b2[o] += dZ2;
    const off = o * C1_DIM;
    for (let i = 0; i < C1_DIM; i += 1) {
      grads.candidateHead.w2[off + i] += dZ2 * cache.c1[i];
      dC1[i] += dZ2 * weights.candidateHead.w2[off + i];
    }
    const sOff = o * CANDIDATE_DIM;
    for (let i = 0; i < CANDIDATE_DIM; i += 1) {
      grads.candidateHead.skipW[sOff + i] += dZ2 * candVec[i];
    }
  }

  for (let o = 0; o < C1_DIM; o += 1) {
    const slope = cache.c1[o] > 0 ? 1 : LEAKY_SLOPE;
    const dZ1 = dC1[o] * slope;
    grads.candidateHead.b1[o] += dZ1;
    const off = o * CANDIDATE_DIM;
    for (let i = 0; i < CANDIDATE_DIM; i += 1) {
      grads.candidateHead.w1[off + i] += dZ1 * candVec[i];
    }
  }
}

function loadOutcomes(outcomesPath) {
  if (!outcomesPath || !fs.existsSync(outcomesPath)) return [];
  const rows = [];
  const lines = fs.readFileSync(outcomesPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // Ignore malformed trailing lines
    }
  }
  return rows;
}

function serializeWeights(weights, metadata) {
  const roundArr = (arr) => Array.from(arr, (v) => Math.round(v * 1e6) / 1e6);
  return {
    version: 7,
    architecture: "v7-residual-wide-and-deep",
    demandDim: DEMAND_DIM,
    candidateDim: CANDIDATE_DIM,
    trainedAt: new Date().toISOString(),
    metadata,
    backbone: {
      w1: roundArr(weights.backbone.w1),
      b1: roundArr(weights.backbone.b1),
      w2: roundArr(weights.backbone.w2),
      b2: roundArr(weights.backbone.b2),
      skipW: roundArr(weights.backbone.skipW),
    },
    intentHead: {
      w: roundArr(weights.intentHead.w),
      b: roundArr(weights.intentHead.b),
    },
    topologyHead: {
      w: roundArr(weights.topologyHead.w),
      b: roundArr(weights.topologyHead.b),
    },
    gearHead: {
      w: roundArr(weights.gearHead.w),
      b: roundArr(weights.gearHead.b),
    },
    candidateHead: {
      w1: roundArr(weights.candidateHead.w1),
      b1: roundArr(weights.candidateHead.b1),
      w2: roundArr(weights.candidateHead.w2),
      b2: roundArr(weights.candidateHead.b2),
      skipW: roundArr(weights.candidateHead.skipW),
      w3: roundArr(weights.candidateHead.w3),
      b3: roundArr(weights.candidateHead.b3),
    },
  };
}

function argmax(arr) {
  let best = 0;
  for (let i = 1; i < arr.length; i += 1) {
    if (arr[i] > arr[best]) best = i;
  }
  return best;
}

/**
 * Train the V3 NeuralBrain MLP + Candidate Re-Ranker from the scenario corpus
 * (and optional logged outcomes) via Adam + pairwise margin ranking loss.
 */
export function trainBrainFromCorpus(corpusPath = DEFAULT_CORPUS_PATH, opts = {}) {
  const epochs = opts.epochs ?? 120;
  const lr = opts.lr ?? 0.01;
  const l2 = opts.l2 ?? 1e-4;
  const margin = opts.margin ?? 0.25;
  const batchSize = opts.batchSize ?? 32;
  const seed = opts.seed ?? 133742;
  const evaluateOnly = Boolean(opts.evaluateOnly);
  const outcomesPath = opts.includeOutcomes ? opts.outcomesPath || DEFAULT_OUTCOMES_PATH : null;

  const corpus = JSON.parse(fs.readFileSync(corpusPath, "utf8"));
  const outcomes = outcomesPath ? loadOutcomes(outcomesPath) : [];
  const rng = createRng(seed);

  const { demandTrain, demandVal, pairTrain, pairVal } = buildAugmentedDataset(corpus, outcomes, rng);
  const weights = initWeights(rng);
  const optimizer = new AdamOptimizer(weights, lr, l2);

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    // Shuffle training arrays deterministically each epoch
    for (let i = demandTrain.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [demandTrain[i], demandTrain[j]] = [demandTrain[j], demandTrain[i]];
    }
    for (let i = pairTrain.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [pairTrain[i], pairTrain[j]] = [pairTrain[j], pairTrain[i]];
    }

    const numDemandBatches = Math.ceil(demandTrain.length / batchSize);
    const numPairBatches = Math.ceil(pairTrain.length / batchSize);
    const steps = Math.max(numDemandBatches, numPairBatches);

    for (let b = 0; b < steps; b += 1) {
      optimizer.zeroGrad();
      let activeSamples = 0;

      const dStart = (b % numDemandBatches) * batchSize;
      const dEnd = Math.min(demandTrain.length, dStart + batchSize);
      for (let i = dStart; i < dEnd; i += 1) {
        const sample = demandTrain[i];
        const cache = forwardDemand(sample.x, weights);
        backwardDemand(sample, cache, weights, optimizer.grads);
        activeSamples += 1;
      }

      const pStart = (b % numPairBatches) * batchSize;
      const pEnd = Math.min(pairTrain.length, pStart + batchSize);
      for (let i = pStart; i < pEnd; i += 1) {
        const pair = pairTrain[i];
        const cPos = forwardCandidate(pair.pos, weights);
        const cNeg = forwardCandidate(pair.neg, weights);
        const diff = cPos.prob - cNeg.prob;
        if (diff < margin) {
          // Pairwise margin loss: L = max(0, margin - (pPos - pNeg))
          backwardCandidateSample(pair.pos, cPos, -1.5, weights, optimizer.grads);
          backwardCandidateSample(pair.neg, cNeg, 1.5, weights, optimizer.grads);
        }
        activeSamples += 1;
      }

      const cosineLr = lr * (0.1 + 0.9 * 0.5 * (1 + Math.cos((Math.PI * epoch) / Math.max(1, epochs))));
      optimizer.step(activeSamples, cosineLr);
    }
  }

  // Evaluate on held-out validation splits across all 4 heads
  let intentCorrect = 0;
  let topoCorrect = 0;
  let gearCorrect = 0;
  for (const sample of demandVal) {
    const out = forwardDemand(sample.x, weights);
    if (argmax(out.intentProbs) === sample.intentIdx) intentCorrect += 1;
    if (argmax(out.topoProbs) === sample.topoIdx) topoCorrect += 1;
    if (argmax(out.gearProbs) === sample.gearIdx) gearCorrect += 1;
  }

  let pairCorrect = 0;
  for (const pair of pairVal) {
    const pPos = forwardCandidate(pair.pos, weights).prob;
    const pNeg = forwardCandidate(pair.neg, weights).prob;
    if (pPos > pNeg) pairCorrect += 1;
  }

  const valIntentAccuracy = demandVal.length ? intentCorrect / demandVal.length : 0;
  const valTopoAccuracy = demandVal.length ? topoCorrect / demandVal.length : 0;
  const valGearAccuracy = demandVal.length ? gearCorrect / demandVal.length : 0;
  const valPairAccuracy = pairVal.length ? pairCorrect / pairVal.length : 0;

  const serialized = serializeWeights(weights, {
    epochs,
    demandTrainSize: demandTrain.length,
    demandValSize: demandVal.length,
    pairTrainSize: pairTrain.length,
    pairValSize: pairVal.length,
    outcomesIncluded: outcomes.length,
    valIntentAccuracy: Math.round(valIntentAccuracy * 10000) / 10000,
    valTopoAccuracy: Math.round(valTopoAccuracy * 10000) / 10000,
    valGearAccuracy: Math.round(valGearAccuracy * 10000) / 10000,
    valPairAccuracy: Math.round(valPairAccuracy * 10000) / 10000,
  });

  if (!evaluateOnly) {
    const outPath = opts.outputPath || getDefaultWeightsPath();
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const tmpPath = `${outPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(serialized, null, 2), "utf8");
    fs.renameSync(tmpPath, outPath);
  }

  return {
    valIntentAccuracy,
    valTopoAccuracy,
    valGearAccuracy,
    valPairAccuracy,
    weights: serialized,
  };
}

function parseCliArgs(argv) {
  const opts = {
    evalOnly: false,
    retrain: false,
    epochs: 120,
    corpusPath: DEFAULT_CORPUS_PATH,
    outputPath: getDefaultWeightsPath(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--eval") opts.evalOnly = true;
    else if (a === "--retrain") opts.retrain = true;
    else if (a === "--epochs" && argv[i + 1]) opts.epochs = Number(argv[++i]) || 120;
    else if (a === "--corpus" && argv[i + 1]) opts.corpusPath = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.outputPath = argv[++i];
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  const t0 = performance.now();
  // Train & persist weights unless --eval-only explicitly requested; --eval runs training + validation summary and saves weights so live brain stays updated
  const res = trainBrainFromCorpus(cli.corpusPath, {
    epochs: cli.epochs,
    includeOutcomes: cli.retrain,
    outputPath: cli.outputPath,
    evaluateOnly: cli.evalOnly,
  });
  const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
  console.log(
    JSON.stringify(
      {
        status: cli.evalOnly ? "evaluated" : "trained",
        architecture: res.weights.architecture,
        elapsedMs,
        outputPath: cli.outputPath,
        valIntentAccuracy: Math.round(res.valIntentAccuracy * 10000) / 10000,
        valTopoAccuracy: Math.round(res.valTopoAccuracy * 10000) / 10000,
        valGearAccuracy: Math.round(res.valGearAccuracy * 10000) / 10000,
        valPairAccuracy: Math.round(res.valPairAccuracy * 10000) / 10000,
        metadata: res.weights.metadata,
      },
      null,
      2
    )
  );
}
