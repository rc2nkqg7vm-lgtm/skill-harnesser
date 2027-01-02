#!/usr/bin/env node
/**
 * Constraint Keeper:
 * - Captures user "don't touch / without adding / leave X alone" rules verbatim
 * - Snapshots starting commit (baseSha) + untracked baseline before edits
 * - Verifies all changes since baseSha (committed + staged + unstaged + new untracked files)
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const NO_NEW_DEPS_RE =
  /\b(?:without adding (?:any )?(?:new )?dependenc(?:y|ies)|no new dependenc(?:y|ies)|zero (?:new )?dependenc(?:y|ies)|don't add (?:any )?dependenc(?:y|ies)|do not add (?:any )?dependenc(?:y|ies))\b/i;

const CLAUSE_PREFIX_RE =
  /\b(?:without (?:breaking|touching|changing|altering|modifying|affecting|adding)|don't (?:touch|break|change|modify|alter|add)|do not (?:touch|break|change|modify|alter|add)|never (?:touch|break|change|modify)|no changes to|leave|keep)\b/gi;

const CLAUSE_STOP_RE = /\.(?=\s|$)|[,;\n]|\band (?:then|please|fix|refactor|update|implement|add|build|create)\b/i;

function normalizePathSlashes(p) {
  let s = String(p || "").replace(/\\/g, "/");
  while (s.endsWith("/")) s = s.slice(0, -1);
  return s;
}

function readPackageDeps(pkgJsonText) {
  try {
    const parsed = JSON.parse(pkgJsonText);
    return {
      dependencies: Object.keys(parsed.dependencies || {}).sort(),
      devDependencies: Object.keys(parsed.devDependencies || {}).sort(),
    };
  } catch {
    return { dependencies: [], devDependencies: [] };
  }
}

export function extractUserConstraints(rawPrompt = "") {
  const text = String(rawPrompt || "").replace(/[ \t]+/g, " ");
  const noNewDependencies = NO_NEW_DEPS_RE.test(text);
  const verbatimClauses = [];
  const protectedPaths = [];

  CLAUSE_PREFIX_RE.lastIndex = 0;
  let match;
  while ((match = CLAUSE_PREFIX_RE.exec(text)) !== null) {
    const tail = text.slice(match.index);
    const stopIdx = tail.search(CLAUSE_STOP_RE);
    const clause = (stopIdx > 0 ? tail.slice(0, stopIdx) : tail).trim();
    if (clause && !verbatimClauses.includes(clause)) {
      verbatimClauses.push(clause);
    }

    // Extract file paths (`pricing.js`, `src/auth/login.ts`) and directory stems (`auth/`)
    const pathTokens = clause.match(/\b[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]*|\.[A-Za-z0-9]{1,10}\b)/g) || [];
    for (const tok of pathTokens) {
      const clean = normalizePathSlashes(tok);
      if (clean && !protectedPaths.includes(clean)) {
        protectedPaths.push(clean);
      }
    }
  }

  return {
    noNewDependencies,
    protectedPaths,
    verbatimClauses,
  };
}

function runGitLines(cwd, args) {
  const out = execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    timeout: 4000,
    stdio: ["ignore", "pipe", "ignore"],
  });
  return String(out || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function captureBaselineSnapshot(cwd, constraints) {
  const absCwd = path.resolve(cwd);
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: absCwd,
    encoding: "utf8",
    timeout: 4000,
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

  const baselineUntracked = runGitLines(absCwd, ["ls-files", "--others", "--exclude-standard"]).map(normalizePathSlashes);
  let baselineDeps = { dependencies: [], devDependencies: [] };
  const pkgPath = path.join(absCwd, "package.json");
  if (fs.existsSync(pkgPath)) {
    baselineDeps = readPackageDeps(fs.readFileSync(pkgPath, "utf8"));
  }

  return {
    cwd: absCwd,
    baseSha,
    baselineUntracked,
    baselineDeps,
    constraints,
    capturedAt: new Date().toISOString(),
  };
}

function pathMatchesProtected(changedFile, protectedTarget) {
  const normFile = normalizePathSlashes(changedFile);
  const normTarget = normalizePathSlashes(protectedTarget);
  if (!normFile || !normTarget) return false;
  return (
    normFile === normTarget ||
    normFile.startsWith(`${normTarget}/`) ||
    normFile.endsWith(`/${normTarget}`)
  );
}

export function verifyConstraintsAgainstGit(cwd, baseline) {
  const absCwd = path.resolve(cwd || baseline.cwd);
  const baseSha = baseline.baseSha;
  const constraints = baseline.constraints || { noNewDependencies: false, protectedPaths: [] };

  // Covers committed changes since baseSha + staged + unstaged working-tree edits
  const diffLines = runGitLines(absCwd, ["diff", "--name-status", baseSha]);
  const changedPaths = [];
  for (const line of diffLines) {
    const parts = line.split(/\t+/);
    for (let i = 1; i < parts.length; i += 1) {
      if (parts[i]) changedPaths.push(normalizePathSlashes(parts[i]));
    }
  }

  const baseUntrackedSet = new Set(baseline.baselineUntracked || []);
  const currentUntracked = runGitLines(absCwd, ["ls-files", "--others", "--exclude-standard"]).map(normalizePathSlashes);
  const newUntracked = currentUntracked.filter((f) => !baseUntrackedSet.has(f));

  const allTouched = Array.from(new Set([...changedPaths, ...newUntracked]));
  const violations = [];

  for (const touched of allTouched) {
    for (const prot of constraints.protectedPaths || []) {
      if (pathMatchesProtected(touched, prot)) {
        violations.push(`Protected target '${prot}' was modified/created at '${touched}'.`);
      }
    }
  }

  if (constraints.noNewDependencies) {
    const pkgPath = path.join(absCwd, "package.json");
    if (fs.existsSync(pkgPath)) {
      const currentDeps = readPackageDeps(fs.readFileSync(pkgPath, "utf8"));
      const oldSet = new Set([
        ...(baseline.baselineDeps?.dependencies || []),
        ...(baseline.baselineDeps?.devDependencies || []),
      ]);
      for (const dep of [...currentDeps.dependencies, ...currentDeps.devDependencies]) {
        if (!oldSet.has(dep)) {
          violations.push(`Constraint 'no new dependencies' violated: added '${dep}' to package.json.`);
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    baseSha,
    touchedFilesCount: allTouched.length,
    verbatimClauses: constraints.verbatimClauses || [],
    violations,
  };
}

function parseCli(argv) {
  const opts = { mode: "help", cwd: process.cwd(), demandFile: "", stateFile: "", json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--capture") opts.mode = "capture";
    else if (arg === "--verify") opts.mode = "verify";
    else if (arg === "--cwd" && i + 1 < argv.length) opts.cwd = argv[++i];
    else if (arg === "--demand-file" && i + 1 < argv.length) opts.demandFile = argv[++i];
    else if (arg === "--state-file" && i + 1 < argv.length) opts.stateFile = argv[++i];
    else if (arg === "--json") opts.json = true;
  }
  return opts;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const opts = parseCli(process.argv.slice(2));
  if (opts.mode === "help" || !opts.stateFile) {
    console.log(
      [
        "Usage: node scripts/constraint-keeper.mjs <--capture|--verify> --state-file <json> [options]",
        "  --capture --demand-file <txt> --state-file <json> [--cwd <dir>]",
        "  --verify  --state-file <json> [--cwd <dir>]",
      ].join("\n")
    );
    process.exit(0);
  }
  if (opts.mode === "capture") {
    const promptText = opts.demandFile ? fs.readFileSync(path.resolve(opts.demandFile), "utf8") : "";
    const constraints = extractUserConstraints(promptText);
    const snap = captureBaselineSnapshot(opts.cwd, constraints);
    fs.mkdirSync(path.dirname(path.resolve(opts.stateFile)), { recursive: true });
    fs.writeFileSync(path.resolve(opts.stateFile), JSON.stringify(snap, null, 2));
    console.log(JSON.stringify(snap, null, 2));
  } else if (opts.mode === "verify") {
    const baseline = JSON.parse(fs.readFileSync(path.resolve(opts.stateFile), "utf8"));
    const res = verifyConstraintsAgainstGit(opts.cwd, baseline);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 2);
  }
}
