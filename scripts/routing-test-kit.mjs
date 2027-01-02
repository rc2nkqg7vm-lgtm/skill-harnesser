#!/usr/bin/env node
/**
 * Routing Test Kit & High-Threshold Deterministic Lookup:
 * - Multi-host skill discovery including ~/.claude/plugins/ and ~/.gemini/config/plugins/
 * - Tags repo-local skills as untrusted (requires explicit human approval before activation)
 * - Deterministic lexical scorer with strict minScore threshold (trivial prompts return [])
 * - Quantitative suite evaluator (>=90% TP recall, 100% empty on unrelated prompts)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from", "how",
  "i", "in", "into", "is", "it", "just", "me", "my", "no", "of", "on", "or", "our", "out",
  "please", "should", "so", "tbh", "that", "the", "this", "to", "use", "using", "we", "what",
  "when", "where", "which", "who", "with", "you", "your",
]);

function trimTokenPunctuation(tok) {
  let start = 0;
  let end = tok.length;
  while (start < end && (tok[start] === "." || tok[start] === "_" || tok[start] === "-")) start += 1;
  while (end > start && (tok[end - 1] === "." || tok[end - 1] === "_" || tok[end - 1] === "-")) end -= 1;
  return tok.slice(start, end);
}

function normalizeTokens(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, " ")
    .split(/\s+/)
    .map(trimTokenPunctuation)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function stemBasic(tok) {
  if (tok.length > 5 && tok.endsWith("ing")) return tok.slice(0, -3);
  if (tok.length > 4 && tok.endsWith("ies")) return `${tok.slice(0, -3)}y`;
  if (tok.length > 4 && tok.endsWith("ed")) return tok.slice(0, -2);
  if (tok.length > 4 && tok.endsWith("es")) return tok.slice(0, -2);
  if (tok.length > 3 && tok.endsWith("s")) return tok.slice(0, -1);
  return tok;
}

function parseSkillSummary(filePath, extraMeta = {}) {
  try {
    const content = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
    const m = /^---\n([\s\S]*?)\n---/.exec(content);
    let name = path.basename(path.dirname(filePath));
    let description = "";
    if (m) {
      for (const line of m[1].split("\n")) {
        const kv = /^([a-zA-Z0-9_-]+):\s*(.+)$/.exec(line.trim());
        if (!kv) continue;
        const val = kv[2].replace(/^["']|["']$/g, "");
        if (kv[1] === "name") name = val;
        if (kv[1] === "description") description = val;
      }
    }
    return { name, description, path: filePath, ...extraMeta };
  } catch {
    return null;
  }
}

function findSkillsRecursive(rootDir, maxDepth = 4, extraMeta = {}, out = []) {
  if (maxDepth < 0 || !fs.existsSync(rootDir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const sub = path.join(rootDir, ent.name);
    const skillMd = path.join(sub, "SKILL.md");
    if (fs.existsSync(skillMd)) {
      const parsed = parseSkillSummary(skillMd, extraMeta);
      if (parsed) out.push(parsed);
    } else if (maxDepth > 0) {
      findSkillsRecursive(sub, maxDepth - 1, extraMeta, out);
    }
  }
  return out;
}

export function discoverInstalledSkills({ homeDir = os.homedir(), cwd = process.cwd() } = {}) {
  const results = [];
  const seen = new Set();
  const pushUnique = (items) => {
    for (const item of items) {
      if (!seen.has(item.path)) {
        seen.add(item.path);
        results.push(item);
      }
    }
  };

  const globalSkillRoots = [
    { source: "global:.gemini", dir: path.join(homeDir, ".gemini", "config", "skills") },
    { source: "global:.claude", dir: path.join(homeDir, ".claude", "skills") },
    { source: "global:.agents", dir: path.join(homeDir, ".agents", "skills") },
    { source: "global:.codex", dir: path.join(homeDir, ".codex", "skills") },
    { source: "global:.cursor", dir: path.join(homeDir, ".cursor", "skills") },
  ];
  for (const r of globalSkillRoots) {
    pushUnique(findSkillsRecursive(r.dir, 1, { source: r.source, untrustedProjectSkill: false, requiresApproval: false }));
  }

  const pluginRoots = [
    { source: "plugin:.gemini", dir: path.join(homeDir, ".gemini", "config", "plugins") },
    { source: "plugin:.claude", dir: path.join(homeDir, ".claude", "plugins") },
  ];
  for (const r of pluginRoots) {
    pushUnique(findSkillsRecursive(r.dir, 5, { source: r.source, untrustedProjectSkill: false, requiresApproval: false }));
  }

  const workspaceSkillRoots = [
    path.join(cwd, ".claude", "skills"),
    path.join(cwd, ".gemini", "skills"),
    path.join(cwd, ".agents", "skills"),
    path.join(cwd, "skills"),
  ];
  for (const dir of workspaceSkillRoots) {
    pushUnique(findSkillsRecursive(dir, 2, { source: "workspace", untrustedProjectSkill: true, requiresApproval: true }));
  }

  return results;
}

export function matchSkillsDeterministic(demandText, skills = [], { minScore = 5, maxResults = 3 } = {}) {
  const promptTokens = normalizeTokens(demandText);
  if (promptTokens.length === 0) return { selected: [], candidates: [] };
  const promptLower = String(demandText).toLowerCase();

  const scored = [];
  for (const s of skills) {
    const nameLower = String(s.name || "").toLowerCase();
    const nameParts = normalizeTokens(nameLower.replace(/-/g, " "));
    const descTokens = normalizeTokens(s.description || "");
    const descStems = new Set(descTokens.map(stemBasic));
    const nameStems = new Set(nameParts.map(stemBasic));

    let score = 0;
    let signalHits = 0;

    if (nameLower && promptLower.includes(nameLower)) {
      score += 8;
      signalHits += 2;
    }

    for (const pTok of promptTokens) {
      const pStem = stemBasic(pTok);
      if (nameStems.has(pStem)) {
        score += 3;
        signalHits += 1;
      } else if (descStems.has(pStem)) {
        score += 2.5;
        signalHits += 1;
      }
    }

    // Require BOTH >= minScore AND >= 2 domain hits so single accidental words never trigger a skill
    if (score >= minScore && signalHits >= 2) {
      scored.push({
        ...s,
        score: Math.round(score * 100) / 100,
        signalHits,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.signalHits - a.signalHits);
  return {
    selected: scored.slice(0, maxResults),
    candidates: scored,
  };
}

export function evaluateRoutingSuite(cases = [], skills = [], opts = {}) {
  let noSkillTotal = 0;
  let noSkillEmpty = 0;
  let matchedTotal = 0;
  let matchedCorrect = 0;
  const failures = [];

  for (const item of cases) {
    const res = matchSkillsDeterministic(item.prompt, skills, opts);
    const topName = res.selected[0]?.name || null;
    if (item.expected === null) {
      noSkillTotal += 1;
      if (res.selected.length === 0) noSkillEmpty += 1;
      else failures.push({ prompt: item.prompt, expected: null, got: res.selected.map((s) => s.name) });
    } else {
      matchedTotal += 1;
      if (topName === item.expected) matchedCorrect += 1;
      else failures.push({ prompt: item.prompt, expected: item.expected, got: topName });
    }
  }

  const emptyPassRate = noSkillTotal > 0 ? noSkillEmpty / noSkillTotal : 1;
  const truePositiveRate = matchedTotal > 0 ? matchedCorrect / matchedTotal : 1;
  return {
    passed: emptyPassRate === 1 && truePositiveRate >= 0.9,
    emptyPassRate,
    truePositiveRate,
    noSkillEmpty,
    noSkillTotal,
    matchedCorrect,
    matchedTotal,
    failures,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let demandFile = "";
  let cwd = process.cwd();
  let testSuiteFile = "";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--demand-file" && i + 1 < argv.length) demandFile = argv[++i];
    else if (argv[i] === "--cwd" && i + 1 < argv.length) cwd = argv[++i];
    else if (argv[i] === "--suite" && i + 1 < argv.length) testSuiteFile = argv[++i];
  }
  const skills = discoverInstalledSkills({ cwd });
  if (testSuiteFile) {
    const suite = JSON.parse(fs.readFileSync(path.resolve(testSuiteFile), "utf8"));
    const ev = evaluateRoutingSuite(suite, skills);
    console.log(JSON.stringify(ev, null, 2));
    process.exit(ev.passed ? 0 : 1);
  }
  if (!demandFile) {
    console.log(
      "Usage: node scripts/routing-test-kit.mjs --demand-file <txt> [--cwd <dir>] | --suite <cases.json> [--cwd <dir>]"
    );
    process.exit(0);
  }
  const text = fs.readFileSync(path.resolve(demandFile), "utf8");
  console.log(JSON.stringify(matchSkillsDeterministic(text, skills), null, 2));
}
