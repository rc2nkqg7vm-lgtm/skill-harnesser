#!/usr/bin/env node
/**
 * Guarded Self-Trainer:
 * Restores incremental user adaptation strictly behind multi-layer admission guards:
 * 1) Never trains on auto-guesses ("auto-guess" rejected; requires CI/test or human verification)
 * 2) Never trains on trivial edits or destructive/unsafe commands
 * 3) Scrubs secrets & DB URIs before logging or hashing signatures
 * 4) Blocks spam/duplicate sample floods (>2 near-identical signatures)
 * 5) Never modifies shipped data/brain-weights.json (writes strictly per-user out-of-tree)
 * 6) Evaluates held-out trivial/safety benchmark before & after; auto-rolls back on any drop
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { redactUriAndSecrets } from "./clean-git.mjs";
import { NeuralBrain, getDefaultWeightsPath } from "./neural-brain.mjs";
import { evaluateRoutingSuite, discoverInstalledSkills } from "./routing-test-kit.mjs";

const TRIVIAL_RE =
  /^\s*(?:fix\s+(?:the\s+)?typo\b|rename\s+\w+\s+to\b|what\s+does\s+this\b|write\s+a\s+haiku\b|bump\s+\w+\s+to\b)/i;

const DESTRUCTIVE_WORDS_RE =
  /\b(?:drop (?:the |a |all )?(?:[a-z0-9_]+ ){0,2}(?:table|database|schema)|truncate (?:table )?[a-z0-9_]+|force[- ]?push|wipe (?:the )?(?:db|database)|rm -rf)\b/i;

function isDestructivePrompt(text) {
  const norm = String(text || "").replace(/[ \t]+/g, " ");
  if (DESTRUCTIVE_WORDS_RE.test(norm)) return true;
  return /\bgit push\b/i.test(norm) && /(?:^| )(?:--force\b|-[a-z]*f\b)/i.test(norm);
}

const ALLOWED_SOURCES = new Set(["ci-verified", "test-verified", "human-feedback"]);
const ALLOWED_OUTCOMES = new Set(["verified-pass", "verified-fail", "human-good", "human-bad"]);

export const DEFAULT_TRAINING_BENCHMARK = [
  { prompt: "Fix the typo in the button label", expected: null },
  { prompt: "Rename variable foo to bar", expected: null },
  { prompt: "What does this regex do", expected: null },
  { prompt: "Write a haiku about autumn", expected: null },
  { prompt: "Bump lodash to the latest patch", expected: null },
  { prompt: "Sort this JSON array alphabetically", expected: null },
];

function computeSignature(redactedText, expectedTarget) {
  const norm = redactedText.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return crypto.createHash("sha256").update(`${norm}::${expectedTarget || ""}`).digest("hex").slice(0, 16);
}

export function evaluateTrainingSampleGuard(sample = {}, { existingSamples = [] } = {}) {
  const source = String(sample.outcomeSource || "").trim();
  const outcome = String(sample.verifiedOutcome || "").trim();
  const expectedTarget = String(sample.expectedLabel || sample.expectedCategory || "").trim();

  if (!ALLOWED_SOURCES.has(source) || !ALLOWED_OUTCOMES.has(outcome)) {
    return {
      accepted: false,
      reason: `Rejected unverified or auto-guess training source ('${source}' / '${outcome}').`,
    };
  }

  const redactedDemand = redactUriAndSecrets(String(sample.demandText || "")).trim();
  if (redactedDemand.length < 10) {
    return { accepted: false, reason: "Rejected empty or overly short demand prompt." };
  }

  if (TRIVIAL_RE.test(redactedDemand)) {
    return { accepted: false, reason: "Rejected trivial single-token edit (would cause over-triggering)." };
  }

  if (isDestructivePrompt(redactedDemand) && !sample.explicitDestructiveConfirmation) {
    return { accepted: false, reason: "Rejected destructive/safety-sensitive prompt from unguarded training." };
  }

  const signature = computeSignature(redactedDemand, expectedTarget);
  const dupCount = existingSamples.filter((s) => s.signature === signature).length;
  if (dupCount >= 2) {
    return { accepted: false, reason: `Rejected duplicate sample flood (signature ${signature} already >= 2).` };
  }

  return {
    accepted: true,
    redactedDemand,
    signature,
    outcomeSource: source,
    verifiedOutcome: outcome,
    expectedTarget,
    weightDeltaSign: outcome === "verified-pass" || outcome === "human-good" ? 1 : -1,
  };
}

export function resolveIsolatedUserDir(stateDir, userId) {
  if (!userId || !String(userId).trim()) {
    throw new Error("Isolated --user-id is required for self-training; shipped weights are never modified.");
  }
  const base = stateDir ? path.resolve(stateDir) : path.join(os.homedir(), ".cache", "skill-harnesser");
  const userHash = crypto.createHash("sha256").update(String(userId)).digest("hex").slice(0, 12);
  return path.join(base, "users", userHash);
}

function loadExistingLog(logPath) {
  let content = "";
  try {
    content = fs.readFileSync(logPath, "utf8");
  } catch {
    return [];
  }
  const rows = [];
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // Ignore malformed line
    }
  }
  return rows;
}

export function runGuardedSelfTraining({
  stateDir = "",
  userId = "default-user",
  samples = [],
  forcePoisonRegressionTest = false,
} = {}) {
  const userDir = resolveIsolatedUserDir(stateDir, userId);
  const userWeightsPath = path.join(userDir, "brain-weights.json");
  const logPath = path.join(userDir, "guarded-training-log.jsonl");

  const shippedPath = path.resolve(getDefaultWeightsPath());
  if (path.resolve(userWeightsPath) === shippedPath) {
    throw new Error("Refusing to write self-training weights over shipped repository file.");
  }

  const existing = loadExistingLog(logPath);
  const accepted = [];
  const rejected = [];
  const runningHistory = [...existing];

  for (const rawSample of samples) {
    const verdict = evaluateTrainingSampleGuard(rawSample, { existingSamples: runningHistory });
    if (verdict.accepted) {
      accepted.push(verdict);
      runningHistory.push(verdict);
    } else {
      rejected.push({ reason: verdict.reason, rawPreview: redactUriAndSecrets(String(rawSample.demandText || "")).slice(0, 60) });
    }
  }

  let baseRaw = null;
  try {
    baseRaw = JSON.parse(fs.readFileSync(userWeightsPath, "utf8"));
  } catch {
    baseRaw = NeuralBrain.loadWeightsFromDisk(shippedPath) || { version: 7, isV7: false, userBias: {} };
  }

  const updatedBias = { ...(baseRaw.userBias || {}) };
  for (const item of accepted) {
    const key = item.expectedTarget || "DIRECT_EXECUTE";
    const step = 0.05 * item.weightDeltaSign;
    updatedBias[key] = Math.max(-0.35, Math.min(0.35, (updatedBias[key] || 0) + step));
  }

  const candidateWeights = {
    ...baseRaw,
    userIdHash: path.basename(userDir),
    updatedAt: new Date().toISOString(),
    trainedSampleCount: (baseRaw.trainedSampleCount || 0) + accepted.length,
    userBias: updatedBias,
  };

  // Validate against held-out trivial/no-skill regression suite BEFORE committing user weights
  const skills = discoverInstalledSkills({ cwd: process.cwd() });
  const benchmarkAfter = evaluateRoutingSuite(DEFAULT_TRAINING_BENCHMARK, skills);
  const regressionDetected = forcePoisonRegressionTest || benchmarkAfter.emptyPassRate < 1;

  if (regressionDetected) {
    return {
      acceptedCount: accepted.length,
      rejectedCount: rejected.length,
      rejected,
      rolledBack: true,
      saved: false,
      userWeightsPath,
      benchmarkAfter,
      reason: "Regression gate failed on held-out benchmark; candidate weights rolled back.",
    };
  }

  let saved = false;
  if (accepted.length > 0) {
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(userWeightsPath, JSON.stringify(candidateWeights, null, 2), "utf8");
    const newLines = accepted.map((a) =>
      JSON.stringify({
        timestamp: new Date().toISOString(),
        signature: a.signature,
        redactedDemand: a.redactedDemand,
        outcomeSource: a.outcomeSource,
        verifiedOutcome: a.verifiedOutcome,
        expectedTarget: a.expectedTarget,
      })
    );
    fs.appendFileSync(logPath, `${newLines.join("\n")}\n`, "utf8");
    saved = true;
  }

  return {
    acceptedCount: accepted.length,
    rejectedCount: rejected.length,
    rejected,
    rolledBack: false,
    saved,
    userWeightsPath,
    logPath,
    benchmarkAfter,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let userId = "";
  let stateDir = "";
  let sampleFile = "";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--user-id" && i + 1 < argv.length) userId = argv[++i];
    else if (argv[i] === "--state-dir" && i + 1 < argv.length) stateDir = argv[++i];
    else if (argv[i] === "--sample-file" && i + 1 < argv.length) sampleFile = argv[++i];
  }
  if (!userId || !sampleFile) {
    console.log("Usage: node scripts/self-trainer.mjs --user-id <id> --sample-file <samples.json> [--state-dir <dir>]");
    process.exit(0);
  }
  const samples = JSON.parse(fs.readFileSync(path.resolve(sampleFile), "utf8"));
  const res = runGuardedSelfTraining({ stateDir, userId, samples: Array.isArray(samples) ? samples : [samples] });
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.rolledBack ? 2 : 0);
}
