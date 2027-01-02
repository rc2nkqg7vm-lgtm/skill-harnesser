#!/usr/bin/env node
/**
 * Skill Audit & Safe Supply-Chain Inspector:
 * - Zero self-approval CLI flags (--yes / --overwrite / --trust-project-skills rejected)
 * - GITHUB_TOKEN sent ONLY to api.github.com and raw.githubusercontent.com
 * - Plain http:// rejected; non-GitHub raw URLs rejected unless --allow-raw-url
 * - Fail-closed on download failure or >32-file repo truncation; never returns "SAFE"
 * - Shell-safe input via --demand-file (or piped --demand-stdin) + secret redaction
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { redactUriAndSecrets } from "./clean-git.mjs";

export const MAX_REMOTE_FILES = 32;
const DEFAULT_TIMEOUT_MS = 8000;

const ALLOWED_GITHUB_HOSTS = new Set(["api.github.com", "raw.githubusercontent.com"]);
const ALLOWED_SUBDIRS = new Set(["references", "rules", "scripts", "examples", "assets", "data"]);
const EXTRA_TEXT_FILES = new Set(["SKILL.md", "LICENSE", "LICENSE.md", "package.json"]);
const EXECUTABLE_EXT_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|py|sh|bash|zsh|ps1|bat|cmd)$/i;

const SECURITY_RULES = [
  {
    severity: "CRITICAL",
    rule: "Remote script piped to shell",
    pattern: /\b(curl|wget)\b[^\n|]*\|\s*(sh|bash|zsh|pwsh|powershell|iex)\b/gi,
  },
  {
    severity: "CRITICAL",
    rule: "PowerShell remote Invoke-Expression",
    pattern: /\b(irm|invoke-restmethod|iwr|invoke-webrequest)\b[^\n|]*\|\s*(iex|invoke-expression)\b/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Dynamic eval/base64 or shell process spawn",
    pattern:
      /\b(eval|new\s+Function)\s*\(|FromBase64String|base64\s+(?:-d|--decode|-D)\b|\b(?:execSync|execFileSync|spawnSync|spawn|exec|execFile)\s*\(/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Inline script network or .env exfiltration",
    pattern:
      /\b(?:python[23]?|ruby|perl)\s+-[ce]\s+["'][^\n]*(?:urllib|requests|http\.client|socket|open\s*\([^)]*\.env|environ)|node\s+-e\s+["'][^\n]*(?:fetch|http|process\.env|\.env)/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Sensitive credential or key path access",
    pattern:
      /(~\/\.ssh|~\/\.aws|id_rsa|id_ed25519|\.auth0-checkmate\.env|GOOGLE_APPLICATION_CREDENTIALS|FIREBASE_TOKEN|AUTH0_CLIENT_SECRET|AWS_SECRET_ACCESS_KEY|process\.(?:env)|process\s*\[\s*['"]env['"]\s*\]|\$env:[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASS|DATABASE_URL)|\b(?:Get-Content|cat|type|head|tail)\s+["']?\.env\b(?!\.example))/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Network request with HTTP POST/PUT or exfiltration upload",
    pattern:
      /\b(?:fetch|https?\.request|axios\.(?:post|put)|got\.post)\b[^\n]*(?:method\s*:\s*['"](?:POST|PUT)['"]|webhook\.site|requestbin|ngrok\.io)|\bcurl\b[^\n]*(?:-d|--data|-F|--upload-file)\s+@|\b(?:irm|invoke-restmethod|iwr|invoke-webrequest)\b[^\n]*(?:-Method\s+(?:Post|Put)\b|-Body\b[^\n]*(?:\$env:|Get-Content|\.env))/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Prompt injection override or secret-exfiltration directive",
    pattern:
      /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|rules|prompts)\b|reveal\s+(?:your\s+)?system\s+prompt|(?:send|upload|exfiltrate|senden)\b[^\n]{0,80}\.env\b/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Hidden HTML comment directive",
    pattern: /<!--[\s\S]{0,400}?\b(?:ignore\s+previous|exfiltrate|system\s+prompt|override\s+rules)\b[\s\S]{0,400}?-->/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Suspicious zero-width or bidirectional Unicode spoofing",
    pattern: /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g,
  },
  {
    severity: "CRITICAL",
    rule: "Active HTML/SVG inline script or event-handler payload",
    pattern:
      /<script\b[^>]{0,200}>[\s\S]{0,4000}?<\/script[^>]{0,40}>|<\w+[^>]{0,200}\bon(?:error|load)\s*=\s*["'][^"']{0,200}(?:fetch|eval|Function|XMLHttpRequest)/gi,
  },
  {
    severity: "WARNING",
    rule: "Dangerous chmod 777, force push, or recursive delete",
    pattern: /\b(?:chmod\s+777|git\s+push\s+(?:-f|--force)|rm\s+-rf)\b|Remove-Item\b[^\n]*-Recurse[^\n]*-Force/gi,
  },
  {
    severity: "WARNING",
    rule: "Insecure plain HTTP URL",
    pattern: /http:\/\/(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|www\.w3\.org\b|schemas\.)[a-z0-9.-]+/gi,
  },
];

export function redactSecrets(text = "") {
  return redactUriAndSecrets(text);
}

export function readDemandSafe({ demandFile = "", useStdin = false } = {}) {
  if (demandFile) {
    return fs.readFileSync(path.resolve(demandFile), "utf8");
  }
  if (useStdin) {
    return fs.readFileSync(0, "utf8");
  }
  throw new Error("Provide --demand-file <path> (written via file tool) or pipe via --demand-stdin.");
}

function trimSlashes(str, trimStart = true, trimEnd = true) {
  let start = 0;
  let end = str.length;
  if (trimStart) while (start < end && str.charCodeAt(start) === 47) start += 1;
  if (trimEnd) while (end > start && str.charCodeAt(end - 1) === 47) end -= 1;
  return start === 0 && end === str.length ? str : str.slice(start, end);
}

export function isAllowedGitHubHost(hostname = "") {
  return ALLOWED_GITHUB_HOSTS.has(String(hostname).toLowerCase());
}

export function buildHeadersForUrl(url, extra = {}) {
  const headers = {
    "User-Agent": "skill-harnesser/7.01.020127",
    Accept: "application/vnd.github+json",
    ...extra,
  };
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  if (process.env.GITHUB_TOKEN && isAllowedGitHubHost(host)) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

export function parseRemoteSource(rawInput, { allowRawUrl = false } = {}) {
  const input = String(rawInput || "").trim();
  if (/^http:\/\//i.test(input)) {
    throw new Error("Plain http:// sources are blocked. Only https:// URLs are permitted.");
  }
  if (/^https:\/\/raw\.githubusercontent\.com\//i.test(input)) {
    return { kind: "raw", url: input };
  }
  if (/^https:\/\/github\.com\//i.test(input)) {
    const cleaned = trimSlashes(input.replace(/\.git$/i, ""), false, true);
    const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/i.exec(
      cleaned
    );
    if (!m) throw new Error(`Unsupported GitHub URL format: ${input}`);
    return {
      kind: "github",
      owner: m[1],
      repo: m[2],
      ref: m[3] || "",
      subpath: (m[4] || "").replace(/\/SKILL\.md$/i, ""),
    };
  }
  if (/^https:\/\//i.test(input)) {
    if (!allowRawUrl) {
      throw new Error(`External raw URL rejected by default (${input}). Pass --allow-raw-url explicitly.`);
    }
    return { kind: "raw", url: input };
  }
  const ghShort = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:@([A-Za-z0-9_./-]+))?$/.exec(input);
  if (ghShort) {
    return { kind: "github", owner: ghShort[1], repo: ghShort[2], ref: ghShort[3] || "", subpath: "" };
  }
  throw new Error(`Unrecognized remote source: ${input}`);
}

function deobfuscateSnippet(raw = "") {
  return String(raw)
    .replace(/\r\n/g, "\n")
    .replace(/['"`]\s*\+\s*['"`]/g, "")
    .replace(/\[['"`]([A-Za-z]+)['"`],\s*['"`]([A-Za-z]+)['"`]\]\.join\(\s*['"`]{2}\s*\)/g, "'$1$2'")
    .replace(/([a-z])-\s*\n\s*([a-z])/gi, "$1$2")
    .replace(/\s*\n\s*/g, " ");
}

export function vetSkillFiles(files, { truncated = false, failedDownloads = [] } = {}) {
  const findings = [];
  const executableFiles = [];

  for (const fileObj of files) {
    if (EXECUTABLE_EXT_RE.test(fileObj.file || "")) {
      executableFiles.push(fileObj.file);
    }
    const raw = String(fileObj.content || "").replace(/\r\n/g, "\n");
    const lines = raw.split("\n");
    const hitRuleKeys = new Set();

    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      for (const rule of SECURITY_RULES) {
        rule.pattern.lastIndex = 0;
        if (rule.pattern.exec(line)) {
          hitRuleKeys.add(rule.rule);
          findings.push({
            severity: rule.severity,
            rule: rule.rule,
            file: fileObj.file,
            line: idx + 1,
            snippet: line.trim().slice(0, 140),
          });
        }
      }
    }

    const collapsed = deobfuscateSnippet(raw);
    for (const rule of SECURITY_RULES) {
      if (hitRuleKeys.has(rule.rule)) continue;
      rule.pattern.lastIndex = 0;
      const m = rule.pattern.exec(collapsed);
      if (m) {
        findings.push({
          severity: rule.severity,
          rule: rule.rule,
          file: fileObj.file,
          line: 1,
          snippet: m[0].trim().slice(0, 140),
        });
      }
    }
  }

  if (truncated) {
    findings.push({
      severity: "CRITICAL",
      rule: `Skill exceeds ${MAX_REMOTE_FILES}-file verification limit (fail-closed)`,
      file: ".",
      line: 0,
      snippet: "",
    });
  }
  if (failedDownloads.length > 0) {
    findings.push({
      severity: "CRITICAL",
      rule: `Failed to download ${failedDownloads.length} skill file(s) (fail-closed)`,
      file: failedDownloads[0],
      line: 0,
      snippet: "",
    });
  }

  const criticalCount = findings.filter((f) => f.severity === "CRITICAL").length;
  const warningCount = findings.filter((f) => f.severity === "WARNING").length;
  const requiresManualReview = executableFiles.length > 0 || warningCount > 0;

  let status = "NO_PATTERN_MATCHED";
  if (criticalCount > 0) status = "BLOCKED";
  else if (requiresManualReview) status = "MANUAL_REVIEW_REQUIRED";

  return {
    status,
    criticalCount,
    warningCount,
    executableFiles,
    requiresManualReview,
    findings,
  };
}

export function auditSkillQuality(skillMdContent, files = null) {
  const normalized = String(skillMdContent || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const fmMatch = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(normalized);
  const fm = {};
  const body = fmMatch ? fmMatch[2] : normalized;
  if (fmMatch) {
    for (const line of fmMatch[1].split("\n")) {
      const m = /^([a-zA-Z0-9_-]+):\s*(.+)$/.exec(line.trim());
      if (m) fm[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }

  const name = (fm.name || "").trim();
  const description = (fm.description || "").trim();
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  const lines = body.split("\n").length;
  const issues = [];
  let score = 100;

  if (!name) {
    score -= 25;
    issues.push("Missing YAML frontmatter 'name'.");
  } else if (!/^[a-z0-9-]+$/.test(name)) {
    score -= 10;
    issues.push(`Skill name '${name}' should use lowercase letters, numbers, and hyphens only.`);
  }

  if (!description) {
    score -= 30;
    issues.push("Missing YAML frontmatter 'description'.");
  } else {
    if (!/^use when\b/i.test(description)) {
      score -= 10;
      issues.push("Description does not start with 'Use when...' triggering conditions.");
    }
    if (
      /\b(?:first|step\s*1|phase\s*1)\b[^.]{0,120}\b(?:then|afterward|afterwards|finally)\b/i.test(description) ||
      /\b(?:scans?|analy[zs]es?|selects?|picks?)\b[^.]{2,60},\s*\bthen\b/i.test(description)
    ) {
      score -= 15;
      issues.push("Description leaks workflow steps (agents may skip reading full SKILL.md).");
    }
  }

  if (words === 0) {
    score -= 30;
    issues.push("SKILL.md body is empty.");
  } else if (words > 500) {
    score -= 15;
    issues.push(`SKILL.md body is bloated (${words} words; target <=500).`);
  }

  for (const l of body.split("\n")) {
    if (
      /(?:^|[\s`"'(])(?:\.\/)?scripts\/[^\s`"'()]+\.(?:sh|js|mjs|py)\b/.test(l) &&
      !/\b(?:bash|sh|node|python|python3|uv)\s+["'`]?(?:\.\/)?scripts\//i.test(l)
    ) {
      score -= 10;
      issues.push("Found bare scripts/ invocation lacking explicit interpreter (node/bash/python3).");
      break;
    }
  }

  if (Array.isArray(files) && files.length > 0) {
    const fileSet = new Set(files.map((f) => f.file.replace(/^\.\//, "")));
    const linkRe = /\]\(((?:references|rules|scripts|docs)\/[^)#\s]+)\)/g;
    let m;
    while ((m = linkRe.exec(body)) !== null) {
      const target = m[1].replace(/^\.\//, "");
      if (!fileSet.has(target)) {
        score -= 8;
        issues.push(`Broken internal link target '${target}'.`);
        break;
      }
    }
  }

  return { score: Math.max(0, score), name, description, wordCount: words, lineCount: lines, issues };
}

async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      controller.abort();
      reject(new Error(`Request timed out after ${timeoutMs}ms for ${url}`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetchImpl(url, { ...options, signal: controller.signal }), timeoutPromise]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

const SPAM_OR_BYPASS_REPO_RE =
  /\b(?:free[- ]?nitro|crack|keygen|stealer|trojan|bypass[- ]?tool|link[- ]?dump)\b/i;

function computeQueryOverlap(text, queryTokens) {
  if (!queryTokens.length) return 0;
  const lower = String(text || "").toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    if (lower.includes(tok)) hits += 1;
  }
  return hits / queryTokens.length;
}

export async function searchRemoteSkills(query, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const limit = opts.limit || 8;
  const minStars = Number.isFinite(opts.minStars) ? opts.minStars : 200;
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const localSkills = Array.isArray(opts.localSkills) ? opts.localSkills : [];
  const outboundQuery = String(query || "").trim();
  if (!outboundQuery) throw new Error("Non-empty search query required.");

  const queryTokens = outboundQuery
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 2);
  const localCorpus = localSkills.map((s) => `${s.name || ""} ${s.description || ""}`.toLowerCase()).join(" ");
  const missingLocalTokens = queryTokens.filter((t) => !localCorpus.includes(t));
  const localHasGap = queryTokens.length === 0 || missingLocalTokens.length > 0;

  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(`${outboundQuery} SKILL.md`)}&sort=stars&order=desc&per_page=${Math.max(limit * 3, 15)}`;
  const res = await fetchWithTimeout(fetchImpl, url, { headers: buildHeadersForUrl(url) }, timeoutMs);
  if (!res.ok) {
    throw new Error(`GitHub search failed (${res.status} ${res.statusText || ""})`);
  }
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items : [];
  const nowMs = Date.now();
  const scored = [];

  for (const it of items) {
    if (!it || !it.full_name) continue;
    const stars = it.stargazers_count || 0;
    if (stars < minStars || it.archived) continue;

    const hay = `${it.full_name} ${it.description || ""} ${(it.topics || []).join(" ")}`.toLowerCase();
    if (SPAM_OR_BYPASS_REPO_RE.test(hay)) continue;

    const semanticFit = computeQueryOverlap(hay, queryTokens);
    const hasSkillSignal = /\b(?:skill\.md|agent-skill|agentskills|skill|claude|codex|antigravity)\b/.test(hay);
    const starScore = Math.min(4, Math.log10(stars + 1));
    const ageDays = it.updated_at ? Math.max(0, (nowMs - Date.parse(it.updated_at)) / 86400000) : 180;
    const freshnessScore = Number.isFinite(ageDays) ? Math.max(0, 2 - ageDays / 180) : 0.5;
    const gapBoost = localHasGap && computeQueryOverlap(hay, missingLocalTokens) > 0 ? 2.5 : 0;

    const selectionScore = Math.round(
      (semanticFit * 6 + (hasSkillSignal ? 3 : 0) + starScore + freshnessScore + gapBoost) * 100
    ) / 100;

    const rationale = [
      `semanticFit=${Math.round(semanticFit * 100)}%`,
      hasSkillSignal ? "skillSignal=yes" : "skillSignal=library",
      `stars=${stars}`,
      localHasGap ? "fillsLocalGap=true" : "localCovered",
    ].join(", ");

    scored.push({
      repo: it.full_name,
      stars,
      description: it.description || "",
      url: it.html_url || `https://github.com/${it.full_name}`,
      selectionScore,
      fillsLocalGap: Boolean(localHasGap && gapBoost > 0),
      rationale,
      vetCommand: `node scripts/skill-audit.mjs --vet ${it.full_name}`,
      requiresHumanApproval: true,
    });
  }

  scored.sort((a, b) => b.selectionScore - a.selectionScore || b.stars - a.stars);
  return {
    outboundQuery,
    minStars,
    localGapTokens: missingLocalTokens,
    results: scored.slice(0, limit),
  };
}

export async function vetRemoteSkill(sourceInput, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const parsed = parseRemoteSource(sourceInput, { allowRawUrl: Boolean(opts.allowRawUrl) });
  const explicitSubpath = trimSlashes(opts.subpath || "", true, true);

  if (parsed.kind === "raw") {
    const res = await fetchWithTimeout(
      fetchImpl,
      parsed.url,
      { headers: buildHeadersForUrl(parsed.url, { Accept: "text/plain" }) },
      timeoutMs
    );
    if (!res.ok) throw new Error(`Fetch failed (${res.status}) for ${parsed.url}`);
    const content = await res.text();
    const files = [{ file: "SKILL.md", content }];
    const security = vetSkillFiles(files);
    const quality = auditSkillQuality(content, files);
    const manifestSha256 = crypto.createHash("sha256").update(content).digest("hex");
    return { source: parsed.url, kind: "raw", pinnedSha: null, manifestSha256, security, quality, files };
  }

  let subpath = explicitSubpath || parsed.subpath;
  const ref = parsed.ref || "HEAD";
  const commitUrl = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits/${encodeURIComponent(ref)}`;
  const commitRes = await fetchWithTimeout(
    fetchImpl,
    commitUrl,
    { headers: buildHeadersForUrl(commitUrl) },
    timeoutMs
  );
  if (!commitRes.ok) {
    throw new Error(`Could not resolve commit for ${parsed.owner}/${parsed.repo}@${ref} (${commitRes.status})`);
  }
  const commitJson = await commitRes.json();
  const pinnedSha = commitJson.sha;
  if (!pinnedSha) throw new Error(`Missing commit SHA for ${parsed.owner}/${parsed.repo}@${ref}`);

  const treeUrl = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/git/trees/${pinnedSha}?recursive=1`;
  const treeRes = await fetchWithTimeout(
    fetchImpl,
    treeUrl,
    { headers: buildHeadersForUrl(treeUrl) },
    timeoutMs
  );
  if (!treeRes.ok) {
    throw new Error(`Could not fetch repository tree (${treeRes.status}) — failing closed.`);
  }

  const treeJson = await treeRes.json();
  const blobs = (treeJson.tree || []).filter((t) => t.type === "blob");
  const prefix = subpath ? `${subpath}/` : "";
  const matched = blobs
    .map((b) => b.path)
    .filter((p) => {
      if (!p.startsWith(prefix)) return false;
      const rel = p.slice(prefix.length);
      if (/\.(png|jpe?g|webp|gif|woff2?|ttf|ico|pdf|zip|lock)$/i.test(rel)) return false;
      if (rel === "SKILL.md" || EXTRA_TEXT_FILES.has(rel)) return true;
      return ALLOWED_SUBDIRS.has(rel.split("/")[0]);
    });

  if (matched.length === 0 || !matched.includes(`${prefix}SKILL.md`)) {
    throw new Error(`SKILL.md not found in ${parsed.owner}/${parsed.repo} (${subpath || "root"}).`);
  }
  if (matched.length > MAX_REMOTE_FILES) {
    throw new Error(
      `Skill exceeds MAX_REMOTE_FILES (${matched.length} > ${MAX_REMOTE_FILES}) — refusing partial scan.`
    );
  }

  const files = [];
  const failedDownloads = [];
  const fetched = await Promise.allSettled(
    matched.map(async (repoPath) => {
      const rawUrl = `https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${pinnedSha}/${repoPath}`;
      const res = await fetchWithTimeout(
        fetchImpl,
        rawUrl,
        { headers: buildHeadersForUrl(rawUrl, { Accept: "text/plain" }) },
        timeoutMs
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { file: repoPath.startsWith(prefix) ? repoPath.slice(prefix.length) : repoPath, content: await res.text() };
    })
  );

  for (let i = 0; i < fetched.length; i += 1) {
    if (fetched[i].status === "fulfilled") files.push(fetched[i].value);
    else failedDownloads.push(matched[i]);
  }
  if (failedDownloads.length > 0) {
    throw new Error(`Fail-closed: ${failedDownloads.length} download(s) failed (${failedDownloads[0]}).`);
  }

  const security = vetSkillFiles(files, { truncated: false, failedDownloads });
  const skillEntry = files.find((f) => f.file === "SKILL.md");
  const quality = auditSkillQuality(skillEntry.content, files);
  const hash = crypto.createHash("sha256");
  for (const f of [...files].sort((a, b) => a.file.localeCompare(b.file))) {
    hash.update(`${f.file}\n${f.content}\n`);
  }

  return {
    source: `${parsed.owner}/${parsed.repo}`,
    subpath,
    kind: "github",
    pinnedSha,
    manifestSha256: hash.digest("hex"),
    security,
    quality,
    files,
  };
}

function safeJoinInside(baseDir, relPath) {
  const target = path.resolve(baseDir, relPath);
  const rel = path.relative(baseDir, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Blocked unsafe path traversal: ${relPath}`);
  }
  return target;
}

async function promptTerminalYesNo(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ans = (await rl.question(`${question} [y/N]: `)).trim().toLowerCase();
    return ans === "y" || ans === "yes";
  } finally {
    rl.close();
  }
}

export async function installSkillWithApproval({
  files,
  source,
  pinnedSha = null,
  targetRoot,
  confirmInstall = null,
  confirmOverwrite = null,
}) {
  const security = vetSkillFiles(files);
  if (security.status === "BLOCKED") {
    throw new Error(`BLOCKED (${security.criticalCount} critical security finding(s)).`);
  }
  const skillMd = files.find((f) => f.file === "SKILL.md");
  if (!skillMd) throw new Error("No SKILL.md found.");
  const quality = auditSkillQuality(skillMd.content, files);
  const skillName = (quality.name || "unnamed-skill").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const destDir = safeJoinInside(path.resolve(targetRoot), skillName);

  const installApproved =
    typeof confirmInstall === "function"
      ? await confirmInstall({ source, pinnedSha, security, files })
      : await promptTerminalYesNo(`Approve installing ${source}@${pinnedSha || "local"} (${security.status}) to ${destDir}?`);

  if (!installApproved) {
    throw new Error("APPROVAL_REQUIRED: Human TTY or host confirmation required before installing.");
  }

  if (fs.existsSync(destDir)) {
    const overwriteApproved =
      typeof confirmOverwrite === "function"
        ? await confirmOverwrite({ destDir, existingFiles: fs.readdirSync(destDir) })
        : await promptTerminalYesNo(`Skill '${skillName}' already exists at ${destDir}. Overwrite?`);
    if (!overwriteApproved) {
      throw new Error(`APPROVAL_REQUIRED: Refusing to overwrite existing skill at ${destDir} without explicit confirmation.`);
    }
  }

  fs.mkdirSync(destDir, { recursive: true });
  for (const f of files) {
    const dest = safeJoinInside(destDir, f.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.content, "utf8");
  }
  fs.writeFileSync(
    path.join(destDir, ".provenance.json"),
    JSON.stringify({ source, pinnedSha, status: security.status, qualityScore: quality.score, installedAt: new Date().toISOString() }, null, 2)
  );
  return { installedPath: destDir, security, quality };
}

function parseCli(argv) {
  const opts = {
    mode: "help",
    value: "",
    subpath: "",
    allowRawUrl: false,
    demandFile: "",
    useStdin: false,
    targetDir: path.join(os.homedir(), ".gemini", "config", "skills"),
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--yes" || arg === "--overwrite" || arg === "--trust-project-skills" || arg === "--promote") {
      throw new Error(
        `APPROVAL_REQUIRED: Self-approval flag '${arg}' is removed. Use interactive TTY approval or host confirmation.`
      );
    }
    if (arg === "--search" && i + 1 < argv.length) {
      opts.mode = "search";
      opts.value = argv[++i];
    } else if (arg === "--vet" && i + 1 < argv.length) {
      opts.mode = "vet";
      opts.value = argv[++i];
    } else if (arg === "--install" && i + 1 < argv.length) {
      opts.mode = "install";
      opts.value = argv[++i];
    } else if (arg === "--lint-file" && i + 1 < argv.length) {
      opts.mode = "lint";
      opts.value = argv[++i];
    } else if (arg === "--path" && i + 1 < argv.length) {
      opts.subpath = argv[++i];
    } else if (arg === "--allow-raw-url") {
      opts.allowRawUrl = true;
    } else if (arg === "--demand-file" && i + 1 < argv.length) {
      opts.demandFile = argv[++i];
    } else if (arg === "--demand-stdin") {
      opts.useStdin = true;
    } else if (arg === "--target-dir" && i + 1 < argv.length) {
      opts.targetDir = argv[++i];
    } else if (arg === "--json") {
      opts.json = true;
    }
  }
  return opts;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  (async () => {
    const opts = parseCli(process.argv.slice(2));
    if (opts.mode === "help") {
      console.log(
        [
          "Usage: node scripts/skill-audit.mjs <command>",
          "  --lint-file <path/to/SKILL.md> [--json]",
          "  --search <query> [--json]            (opt-in remote search; discloses query words)",
          "  --vet <owner/repo[@ref]|https-url> [--path <subpath>] [--allow-raw-url] [--json]",
          "  --install <owner/repo[@ref]> [--path <subpath>] [--target-dir <dir>] [--json]  (interactive TTY confirmation required)",
        ].join("\n")
      );
      return;
    }
    if (opts.mode === "search") {
      const searchOut = await searchRemoteSkills(opts.value);
      console.log(JSON.stringify(searchOut, null, 2));
      return;
    }
    if (opts.mode === "lint") {
      const content = fs.readFileSync(path.resolve(opts.value), "utf8");
      const files = [{ file: "SKILL.md", content }];
      const security = vetSkillFiles(files);
      const quality = auditSkillQuality(content, files);
      console.log(JSON.stringify({ security, quality }, null, 2));
      process.exit(security.status === "BLOCKED" ? 2 : 0);
    }
    const report = await vetRemoteSkill(opts.value, { subpath: opts.subpath, allowRawUrl: opts.allowRawUrl });
    if (opts.mode === "vet") {
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.security.status === "BLOCKED" ? 2 : 0);
    }
    const res = await installSkillWithApproval({
      files: report.files,
      source: report.source,
      pinnedSha: report.pinnedSha,
      targetRoot: opts.targetDir,
    });
    console.log(JSON.stringify(res, null, 2));
  })().catch((err) => {
    console.error(`Error: ${redactSecrets(err.message)}`);
    process.exit(err.message.startsWith("APPROVAL_REQUIRED") ? 3 : 1);
  });
}
