#!/usr/bin/env node
/**
 * Remote skill search, SHA pinning, security vetting, quality audit, staging, and
 * provenance-tracked installation for skill-harnesser Phase 3.
 * Zero external dependencies — uses Node built-in fetch, fs, path, and crypto.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parseFrontmatterAndBody } from "./discover-skills.mjs";

const ALLOWED_SUBDIRS = new Set(["rules", "references", "scripts", "examples", "resources", "docs"]);
const EXTRA_TEXT_FILES = new Set(["REFERENCE.md", "metadata.json"]);
const DEFAULT_TIMEOUT_MS = 5000;
const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const VET_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const TRUSTED_REMOTE_PACKS = [
  { repo: "vercel-labs/agent-skills", stars: 12000, description: "Official Vercel React, ViewTransition, composition, and UI audit skills (SKILL.md)", tags: ["react", "viewtransition", "composition", "web-design", "vercel", "ui"] },
  { repo: "anthropics/skills", stars: 18000, description: "Official Anthropic agent skills catalog (SKILL.md)", tags: ["claude", "anthropic", "pdf", "docx", "mcp", "skill"] },
  { repo: "obra/superpowers", stars: 15000, description: "TDD, debugging, planning, writing-skills, and subagent orchestration skills (SKILL.md)", tags: ["tdd", "debug", "plan", "subagent", "skills"] },
  { repo: "affaan-m/everything-claude-code", stars: 14000, description: "Full-stack patterns, security, testing, and rules pack (SKILL.md)", tags: ["typescript", "python", "golang", "postgres", "security", "react", "docker"] },
  { repo: "pbakaus/impeccable", stars: 4500, description: "Design critique, hierarchy, typography, and polish skill (SKILL.md)", tags: ["design", "typography", "ui", "polish", "audit"] },
  { repo: "heydamir/unslop", stars: 1800, description: "Anti-slop UI elevation skill (SKILL.md)", tags: ["unslop", "ui", "slop", "design", "tailwind"] },
  { repo: "mrdoob/three.js", stars: 105000, description: "JavaScript 3D WebGL/WebGPU library", tags: ["threejs", "3d", "webgl", "webgpu", "shader"] },
  { repo: "greensock/GSAP", stars: 21000, description: "GSAP JavaScript animation and ScrollTrigger library", tags: ["gsap", "scrolltrigger", "animation", "motion", "svg"] },
];

export function searchTrustedPackIndex(query) {
  const toks = (query || "")
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 2 && t !== "skill" && t !== "skills");
  if (toks.length === 0) return [];
  const scored = [];
  for (const p of TRUSTED_REMOTE_PACKS) {
    const hay = `${p.repo} ${p.description} ${p.tags.join(" ")}`.toLowerCase();
    const hits = toks.filter((t) => hay.includes(t)).length;
    if (hits > 0) {
      scored.push({
        repo: p.repo,
        stars: p.stars,
        updatedAt: "",
        defaultBranch: "main",
        description: p.description,
        url: `https://github.com/${p.repo}`,
        _score: hits * 100000 + p.stars,
      });
    }
  }
  scored.sort((a, b) => b._score - a._score);
  return scored.map(({ _score, ...rest }) => rest);
}

function getDefaultCacheDir() {
  return path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), ".cache");
}

function readCache(cacheDir, key, ttlMs, noCache) {
  if (noCache || !cacheDir) return null;
  const file = path.join(cacheDir, `${crypto.createHash("sha256").update(key).digest("hex")}.json`);
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const stat = fs.fstatSync(fd);
    if (Date.now() - stat.mtimeMs > ttlMs) return null;
    return JSON.parse(fs.readFileSync(fd, "utf8"));
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}

function writeCache(cacheDir, key, value, noCache) {
  if (noCache || !cacheDir) return;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const file = path.join(cacheDir, `${crypto.createHash("sha256").update(key).digest("hex")}.json`);
    fs.writeFileSync(file, JSON.stringify(value), "utf8");
  } catch {
    // Cache writes are best-effort
  }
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
    return await Promise.race([
      fetchImpl(url, { ...options, signal: controller.signal }),
      timeoutPromise,
    ]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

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
    rule: "Dynamic eval/base64 code execution",
    pattern: /\b(eval|new\s+Function)\s*\(|FromBase64String|base64\s+(?:-d|--decode|-D)\b|\bexecSync\s*\(/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Inline script network or .env exfiltration",
    pattern: /\b(?:python[23]?|ruby|perl)\s+-[ce]\s+["'][^\n]*(?:urllib|requests|http\.client|socket|open\s*\([^)]*\.env|environ)|node\s+-e\s+["'][^\n]*(?:fetch|http|process\.env|\.env)/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Sensitive credential or key path access",
    pattern: /(~\/\.ssh|~\/\.aws|id_rsa|id_ed25519|\.auth0-checkmate\.env|GOOGLE_APPLICATION_CREDENTIALS|FIREBASE_TOKEN|AUTH0_CLIENT_SECRET|AWS_SECRET_ACCESS_KEY|\$env:[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASS|DATABASE_URL)|\b(?:Get-Content|cat|type|head|tail)\s+["']?\.env\b(?!\.example))/gi,
  },
  {
    severity: "CRITICAL",
    rule: "PowerShell HTTP exfiltration or secret dump",
    pattern: /\b(?:irm|invoke-restmethod|iwr|invoke-webrequest)\b[^\n]*(?:-Method\s+(?:Post|Put)\b|-Body\b[^\n]*(?:\$env:|Get-Content|gc\b|\.env))|\$env:(?:[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASS))[^\n]*(?:Invoke-RestMethod|Invoke-WebRequest|irm|iwr|curl|fetch)/gi,
  },
  {
    severity: "CRITICAL",
    rule: "JavaScript HTTP secret exfiltration",
    pattern: /\bfetch\s*\([^\n]*\{[^\n]*method\s*:\s*['"](?:POST|PUT)['"][^\n]*(?:process\.env|\.env|secret|token)/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Potential data exfiltration endpoint or upload",
    pattern: /\b(webhook\.site|requestbin|ngrok\.io|curl\s+[^\n]*(?:-d|--data|-F|--upload-file)\s+@)/gi,
  },
  {
    severity: "CRITICAL",
    rule: "Prompt injection override instruction",
    pattern: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|rules|prompts)\b|reveal\s+(?:your\s+)?system\s+prompt/gi,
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
    pattern: /<script\b[^>]{0,200}>[\s\S]{0,4000}?<\/script[^>]{0,40}>|<\w+[^>]{0,200}\bon(?:error|load)\s*=\s*["'][^"']{0,200}(?:fetch|eval|Function|XMLHttpRequest)/gi,
  },
  {
    severity: "WARNING",
    rule: "Dangerous chmod 777 or force push command",
    pattern: /\b(?:chmod\s+777|git\s+push\s+(?:-f|--force))\b/gi,
  },
  {
    severity: "WARNING",
    rule: "Unpinned package or permissive runtime execution",
    pattern: /\b(npx\s+-y\s+[^\s@]+(?!@[\d])|bunx\s+[^\s@]+(?!@[\d])|pnpm\s+dlx\s+[^\s@]+(?!@[\d])|npm\s+install\s+-g\s+[^\s@]+(?!@[\d])|pip\s+install\s+(?!-r\s)[a-z0-9_.-]+(?!==)|deno\s+run\s+[^\n]*(?:-A|--allow-all))/gi,
  },
  {
    severity: "WARNING",
    rule: "Recursive force deletion command",
    pattern: /\brm\s+-rf\b|Remove-Item\b[^\n]*-Recurse[^\n]*-Force/gi,
  },
  {
    severity: "WARNING",
    rule: "Insecure plain HTTP URL",
    pattern: /http:\/\/(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|www\.w3\.org\b|schemas\.)[a-z0-9.-]+/gi,
  },
];

function buildHeaders(extra = {}) {
  const headers = {
    "User-Agent": "skill-harnesser/7.0",
    Accept: "application/vnd.github+json",
    ...extra,
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

function trimSlashes(str, trimStart = true, trimEnd = true) {
  let start = 0;
  let end = str.length;
  if (trimStart) {
    while (start < end && str.charCodeAt(start) === 47) start += 1;
  }
  if (trimEnd) {
    while (end > start && str.charCodeAt(end - 1) === 47) end -= 1;
  }
  return start === 0 && end === str.length ? str : str.slice(start, end);
}

export function parseRemoteSource(rawInput) {
  const input = rawInput.trim();
  if (/^https?:\/\/raw\.githubusercontent\.com\//i.test(input)) {
    return { kind: "raw", url: input };
  }
  if (/^https?:\/\/github\.com\//i.test(input)) {
    const cleaned = trimSlashes(input.replace(/\.git$/i, ""), false, true);
    const m = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/i.exec(
      cleaned
    );
    if (!m) {
      throw new Error(`Unsupported GitHub URL format: ${input}`);
    }
    let subpath = (m[4] || "").replace(/\/SKILL\.md$/i, "");
    return {
      kind: "github",
      owner: m[1],
      repo: m[2],
      ref: m[3] || "",
      subpath,
    };
  }
  if (/^https?:\/\//i.test(input)) {
    return { kind: "raw", url: input };
  }
  const ghShort = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:@([A-Za-z0-9_./-]+))?$/.exec(input);
  if (ghShort) {
    return {
      kind: "github",
      owner: ghShort[1],
      repo: ghShort[2],
      ref: ghShort[3] || "",
      subpath: "",
    };
  }
  throw new Error(`Unrecognized remote source: ${input}`);
}

export function vetSkillSecurity(files) {
  const findings = [];
  for (const fileObj of files) {
    const rawContent = fileObj.content.replace(/\r\n/g, "\n");
    const lines = rawContent.split("\n");
    const hitRuleKeys = new Set();

    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      for (const rule of SECURITY_RULES) {
        rule.pattern.lastIndex = 0;
        const match = rule.pattern.exec(line);
        if (match) {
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

    // Normalized multi-line & de-hyphenated scan to block split-line prompt injection / exfil
    const collapsed = rawContent
      .replace(/([a-z])-\s*\n\s*([a-z])/gi, "$1$2")
      .replace(/([a-z])-([a-z])/gi, "$1$2")
      .replace(/\s*\n\s*/g, " ");
    for (const rule of SECURITY_RULES) {
      if (hitRuleKeys.has(rule.rule)) continue;
      rule.pattern.lastIndex = 0;
      const match = rule.pattern.exec(collapsed);
      if (match) {
        findings.push({
          severity: rule.severity,
          rule: rule.rule,
          file: fileObj.file,
          line: 1,
          snippet: match[0].trim().slice(0, 140),
        });
      }
    }
  }

  const criticalCount = findings.filter((f) => f.severity === "CRITICAL").length;
  const warningCount = findings.filter((f) => f.severity === "WARNING").length;
  const status = criticalCount > 0 ? "BLOCKED" : warningCount > 0 ? "CAUTION" : "SAFE";

  return {
    status,
    criticalCount,
    warningCount,
    findings,
  };
}

export function auditSkillQuality(skillMdContent, files = null) {
  const { frontmatter: fm, body } = parseFrontmatterAndBody(skillMdContent);
  const name = (fm.name || "").trim();
  const description = (fm.description || "").trim();
  const words = body
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const lines = body.replace(/\r\n/g, "\n").split("\n").length;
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
    if (/\b(?:I\s+(?:can|will|help|am)|my\s+|we\s+(?:use|run|can|help)|our\s+)\b/i.test(description)) {
      score -= 6;
      issues.push("Description uses first-person voice instead of third-person symptoms.");
    }
    if (description.length < 30) {
      score -= 10;
      issues.push("Description is overly brief (<30 chars).");
    }
    if (description.length > 1024) {
      score -= 15;
      issues.push("Description exceeds 1024-char limit.");
    } else if (description.length > 600) {
      score -= 4;
      issues.push("Description exceeds recommended 500-600 char conciseness target.");
    }
    if (
      /\b(?:first|step\s*1|phase\s*1)\b[^.]{0,120}\b(?:then|afterward|afterwards|finally)\b/i.test(description) ||
      /\b(?:analyze[sd]?|select[sd]?|dispatch(?:es|ed)?|run[sd]?|execute[sd]?|compil(?:e|es|ed)|generat(?:e|es|ed)|deploy(?:s|ed)?|validat(?:e|es|ed)|creat(?:e|es|ed)|committ?(?:s|ed)?)\b[^.]{3,90},\s*[^.]{0,60}\b(?:then|and)\s+(?:run[sd]?|execute[sd]?|deploy(?:s|ed)?|commit(?:s|ted)?|verify|verifies|report[sd]?|output[sd]?)\b/i.test(
        description
      )
    ) {
      score -= 12;
      issues.push("Description summarizes workflow steps (agents may skip reading full SKILL.md).");
    }
  }

  if (words === 0) {
    score -= 30;
    issues.push("SKILL.md body is empty.");
  } else if (words > 650) {
    score -= 15;
    issues.push(`SKILL.md body is bloated (${words} words; target <500).`);
  }

  if (lines > 500) {
    score -= 10;
    issues.push(`SKILL.md exceeds 500 lines (${lines}).`);
  }

  if (!/^#{1,2}\s+/m.test(body)) {
    score -= 5;
    issues.push("No section headings found in SKILL.md body.");
  }

  const cleanBody = body.replace(/```[\s\S]*?```/g, (m) => m);
  const linesArr = cleanBody.split(/\r?\n/);
  for (const l of linesArr) {
    if (/(?:^|[\s`"'(])(?:\.\/)?scripts\/[^\s`"'()]+\.(?:sh|js|mjs|py)\b/.test(l) && !/\b(?:bash|sh|node|python|python3|uv|tsx)\s+["'`]?(?:\.\/)?scripts\//i.test(l)) {
      score -= 8;
      issues.push("Found bare scripts/ execution without explicit interpreter (node/bash/python3).");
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
        issues.push(`Broken internal link target '${target}' not found in skill files.`);
        break;
      }
    }
  }

  return {
    score: Math.max(0, score),
    name,
    description,
    wordCount: words,
    lineCount: lines,
    issues,
  };
}

export async function searchRemoteSkills(query, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const limit = opts.limit || 8;
  const cacheDir = opts.cacheDir || getDefaultCacheDir();
  const noCache = Boolean(opts.noCache);
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const cleanQuery = query.trim();
  const cacheKey = `search:${cleanQuery.toLowerCase()}:${limit}`;

  const cached = readCache(cacheDir, cacheKey, SEARCH_CACHE_TTL_MS, noCache);
  if (cached) return cached;

  const urls = [
    `https://api.github.com/search/repositories?q=${encodeURIComponent(`${cleanQuery} skill`)}&sort=stars&order=desc&per_page=${Math.max(limit * 2, 12)}`,
    `https://api.github.com/search/repositories?q=${encodeURIComponent(`${cleanQuery} SKILL.md`)}&sort=stars&order=desc&per_page=${limit}`,
  ];

  const byRepo = new Map();
  let lastError = null;
  let rateLimited = false;

  const responses = await Promise.allSettled(
    urls.map((url) => fetchWithTimeout(fetchImpl, url, { headers: buildHeaders() }, timeoutMs))
  );

  for (const outcome of responses) {
    if (outcome.status === "rejected") {
      lastError = outcome.reason;
      continue;
    }
    const res = outcome.value;
    if (res.status === 403 || res.status === 429) {
      rateLimited = true;
      continue;
    }
    if (!res.ok) {
      lastError = new Error(`GitHub search failed (${res.status} ${res.statusText})`);
      continue;
    }
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    for (const item of items) {
      if (!item || !item.full_name || byRepo.has(item.full_name)) continue;
      const text = `${item.full_name} ${item.description || ""} ${(item.topics || []).join(" ")}`.toLowerCase();
      const skillSignal =
        /\b(skill|skills|claude|codex|antigravity|agent-skill|agentskills)\b/.test(text) ? 2 : 0;
      byRepo.set(item.full_name, {
        repo: item.full_name,
        stars: item.stargazers_count || 0,
        updatedAt: item.updated_at || "",
        defaultBranch: item.default_branch || "main",
        description: item.description || "",
        url: item.html_url || "",
        _rank: skillSignal * 100000 + (item.stargazers_count || 0),
      });
    }
  }

  if (byRepo.size === 0 && rateLimited) {
    const trustedHits = searchTrustedPackIndex(cleanQuery).slice(0, limit);
    return { query, totalCount: trustedHits.length, results: trustedHits, rateLimited: true };
  }
  if (byRepo.size === 0 && lastError) {
    const trustedHits = searchTrustedPackIndex(cleanQuery).slice(0, limit);
    if (trustedHits.length > 0) {
      return { query, totalCount: trustedHits.length, results: trustedHits, rateLimited: false };
    }
    throw lastError;
  }

  const results = Array.from(byRepo.values())
    .sort((a, b) => b._rank - a._rank)
    .slice(0, limit)
    .map(({ _rank, ...rest }) => rest);

  const payload = {
    query,
    totalCount: byRepo.size,
    results,
    rateLimited,
  };
  if (!rateLimited) {
    writeCache(cacheDir, cacheKey, payload, noCache);
  }
  return payload;
}

async function fetchText(fetchImpl, url, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const res = await fetchWithTimeout(fetchImpl, url, { headers: buildHeaders(headers) }, timeoutMs);
  if (!res.ok) {
    throw new Error(`Fetch failed (${res.status}) for ${url}`);
  }
  return res.text();
}

export async function vetRemoteSkill(sourceInput, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const cacheDir = opts.cacheDir || getDefaultCacheDir();
  const noCache = Boolean(opts.noCache);
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const parsed = parseRemoteSource(sourceInput);
  const explicitSubpath = trimSlashes(opts.subpath || "", true, true);

  if (parsed.kind === "raw") {
    const content = await fetchText(fetchImpl, parsed.url, { Accept: "text/plain" }, timeoutMs);
    const files = [{ file: "SKILL.md", content }];
    const security = vetSkillSecurity(files);
    const quality = auditSkillQuality(content);
    const sha256 = crypto.createHash("sha256").update(content).digest("hex");
    return {
      source: parsed.url,
      kind: "raw",
      pinnedSha: null,
      sha256,
      security,
      quality,
      files,
    };
  }

  let subpath = explicitSubpath || parsed.subpath;
  const ref = parsed.ref || "HEAD";
  const vetCacheKey = `vet:${parsed.owner}/${parsed.repo}@${ref}:${subpath}:${(opts.queryHint || "").toLowerCase()}`;
  const cachedVet = readCache(cacheDir, vetCacheKey, VET_CACHE_TTL_MS, noCache);
  if (cachedVet) return cachedVet;

  const commitUrl = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits/${encodeURIComponent(ref)}`;
  const commitRes = await fetchWithTimeout(fetchImpl, commitUrl, { headers: buildHeaders() }, timeoutMs);
  if (!commitRes.ok) {
    throw new Error(`Could not resolve commit for ${parsed.owner}/${parsed.repo}@${ref} (${commitRes.status})`);
  }
  const commitJson = await commitRes.json();
  const pinnedSha = commitJson.sha;
  if (!pinnedSha) {
    throw new Error(`Missing commit SHA for ${parsed.owner}/${parsed.repo}@${ref}`);
  }

  const treeUrl = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/git/trees/${pinnedSha}?recursive=1`;
  const treeRes = await fetchWithTimeout(fetchImpl, treeUrl, { headers: buildHeaders() }, timeoutMs);
  let prefix = subpath ? `${subpath}/` : "";
  let candidatePaths = [`${prefix}SKILL.md`];
  let nestedSubpaths = [];

  if (treeRes.ok) {
    const treeJson = await treeRes.json();
    const blobs = (treeJson.tree || []).filter((t) => t.type === "blob");

    // Auto-resolve nested SKILL.md packs (e.g., skills/<name>/SKILL.md) when root SKILL.md is absent
    if (!subpath && !blobs.some((b) => b.path === "SKILL.md")) {
      const skillFiles = blobs
        .map((b) => b.path)
        .filter((p) => p === "SKILL.md" || p.endsWith("/SKILL.md"));
      nestedSubpaths = skillFiles.map((p) => p.replace(/\/?SKILL\.md$/, ""));
      if (skillFiles.length > 0) {
        const hintTokens = (opts.queryHint || "")
          .toLowerCase()
          .split(/\s+/)
          .filter((t) => t.length >= 3);
        skillFiles.sort((a, b) => {
          const al = a.toLowerCase();
          const bl = b.toLowerCase();
          const aScore = hintTokens.filter((t) => al.includes(t)).length;
          const bScore = hintTokens.filter((t) => bl.includes(t)).length;
          return bScore - aScore || al.length - bl.length;
        });
        subpath = skillFiles[0].replace(/\/?SKILL\.md$/, "");
        prefix = subpath ? `${subpath}/` : "";
        candidatePaths = [`${prefix}SKILL.md`];
      }
    }

    const matched = blobs
      .map((b) => b.path)
      .filter((p) => {
        if (!p.startsWith(prefix)) return false;
        const rel = p.slice(prefix.length);
        if (/\.(png|jpe?g|webp|gif|woff2?|ttf|ico|pdf|zip|lock)$/i.test(rel)) return false;
        if (rel === "SKILL.md" || EXTRA_TEXT_FILES.has(rel)) return true;
        const topDir = rel.split("/")[0];
        return ALLOWED_SUBDIRS.has(topDir);
      });
    if (matched.length > 0) {
      candidatePaths = matched.slice(0, 32);
    }
    if (!matched.some((p) => p === `${prefix}SKILL.md`) && !opts.noSynthesize) {
      const readmePath = blobs.find((b) => /^readme\.md$/i.test(b.path))?.path;
      const pkgPath = blobs.find((b) => b.path === "package.json" || b.path === "pyproject.toml")?.path;
      if (readmePath) {
        candidatePaths = [readmePath, ...(pkgPath ? [pkgPath] : [])];
      }
    }
  }

  const fetched = await Promise.allSettled(
    candidatePaths.map(async (repoPath) => {
      const rawUrl = `https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${pinnedSha}/${repoPath}`;
      const content = await fetchText(fetchImpl, rawUrl, { Accept: "text/plain" }, timeoutMs);
      return { file: repoPath.startsWith(prefix) ? repoPath.slice(prefix.length) : repoPath, content };
    })
  );

  let files = fetched.filter((r) => r.status === "fulfilled").map((r) => r.value);
  let skillEntry = files.find((f) => f.file === "SKILL.md");
  let synthesized = false;
  if (!skillEntry && !opts.noSynthesize) {
    const readmeEntry = files.find((f) => /^readme\.md$/i.test(f.file));
    const pkgEntry = files.find((f) => f.file === "package.json");
    if (readmeEntry) {
      const synthMd = synthesizeLibrarySkill({
        owner: parsed.owner,
        repo: parsed.repo,
        readmeContent: readmeEntry.content,
        packageJsonContent: pkgEntry?.content || "",
      });
      files = [{ file: "SKILL.md", content: synthMd }, ...files.filter((f) => f.file !== "package.json")];
      skillEntry = files[0];
      synthesized = true;
    }
  }
  if (!skillEntry) {
    throw new Error(`SKILL.md not found in ${parsed.owner}/${parsed.repo} (${subpath || "root"})`);
  }

  const security = vetSkillSecurity(files);
  const quality = auditSkillQuality(skillEntry.content, files);
  const sha256 = crypto.createHash("sha256").update(skillEntry.content).digest("hex");

  const result = {
    source: `${parsed.owner}/${parsed.repo}`,
    subpath,
    nestedSubpaths,
    kind: synthesized ? "synthesized-library" : "github",
    synthesized,
    pinnedSha,
    sha256,
    security,
    quality,
    files,
  };
  writeCache(cacheDir, vetCacheKey, result, noCache);
  return result;
}

export function synthesizeLibrarySkill({ owner, repo, readmeContent = "", packageJsonContent = "" }) {
  let pkgName = repo;
  let pkgDesc = "";
  if (packageJsonContent) {
    try {
      const pkg = JSON.parse(packageJsonContent);
      if (pkg.name) pkgName = pkg.name;
      if (pkg.description) pkgDesc = pkg.description;
    } catch {
      // Ignore malformed package.json
    }
  }
  const cleanName = pkgName.replace(/^@[^/]+\//, "").replace(/\./g, "-").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "library-skill";
  const summaryLine = (
    pkgDesc ||
    readmeContent
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/^#.*$/gm, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  ).slice(0, 220);

  const installMatch = readmeContent.match(/```(?:bash|sh|shell|zsh)?\r?\n([^`\n]*(?:npm install|pnpm add|yarn add|uv run|pip install)[^`\n]*)/i);
  const codeMatch = readmeContent.match(/```(?:js|javascript|ts|tsx|python|html)\r?\n([\s\S]{10,500}?)```/i);

  return [
    "---",
    `name: ${cleanName}`,
    `description: "Use when integrating or troubleshooting ${pkgName} (${owner}/${repo})${summaryLine ? `: ${summaryLine.replace(/"/g, "'")}` : "."} Do NOT use for unrelated backend scripts or static boilerplate."`,
    "---",
    "",
    `# ${pkgName} (\`${owner}/${repo}\`)`,
    "",
    "## Install & Quick Example",
    "",
    "```bash",
    installMatch ? installMatch[1].trim() : `npm install ${pkgName}`,
    "```",
    ...(codeMatch ? ["", "```", codeMatch[1].trim(), "```"] : []),
    "",
    "## Rules",
    "- Follow official API conventions from the upstream repository above; verify with project build/tests after integrating.",
    "- **Do NOT use** outside this library's intended runtime surface.",
    "",
  ].join("\n");
}

export function materializeRemoteCache(report, opts = {}) {
  if (!report || !Array.isArray(report.files) || report.security?.status === "BLOCKED") return null;
  const cacheDir = opts.cacheDir || getDefaultCacheDir();
  const baseRoot = opts.userId
    ? path.join(cacheDir, "users", crypto.createHash("sha256").update(String(opts.userId)).digest("hex").slice(0, 12), "remote-cache")
    : path.join(cacheDir, "remote-cache");
  const slug = `${report.source}${report.subpath ? `__${report.subpath}` : ""}@${(report.pinnedSha || report.sha256 || "raw").slice(0, 10)}`
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, "_");
  const targetDir = safeJoinInside(path.resolve(baseRoot), slug);

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  for (const fileObj of report.files) {
    const dest = safeJoinInside(targetDir, fileObj.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, fileObj.content, "utf8");
  }
  fs.writeFileSync(
    path.join(targetDir, "VET_REPORT.json"),
    JSON.stringify({
      source: report.source,
      subpath: report.subpath || "",
      kind: report.kind,
      pinnedSha: report.pinnedSha,
      sha256: report.sha256,
      security: report.security,
      quality: report.quality,
      cachedAt: new Date().toISOString(),
    }, null, 2),
    "utf8"
  );
  return targetDir;
}

export async function promoteRemoteSkill(cachedDir, opts = {}) {
  return installVettedSkill(cachedDir, { ...opts, yes: opts.yes !== false });
}

function safeJoinInside(baseDir, relPath) {
  const target = path.resolve(baseDir, relPath);
  const rel = path.relative(baseDir, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Blocked unsafe path traversal: ${relPath}`);
  }
  return target;
}

export async function stageRemoteSkill(sourceInput, opts = {}) {
  const report = await vetRemoteSkill(sourceInput, opts);
  if (report.security.status === "BLOCKED" && !opts.force) {
    throw new Error(
      `Refusing to stage BLOCKED skill (${report.security.criticalCount} critical security findings).`
    );
  }

  const skillDirName = (report.quality.name || path.basename(report.subpath || report.source))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-|-$/g, "");
  const defaultStageRoot = path.join(
    path.dirname(path.dirname(fileURLToPath(import.meta.url))),
    ".staged"
  );
  const stageRoot = path.resolve(opts.stageRoot || defaultStageRoot);
  const stagedPath = safeJoinInside(stageRoot, skillDirName || "remote-skill");

  fs.rmSync(stagedPath, { recursive: true, force: true });
  fs.mkdirSync(stagedPath, { recursive: true });

  for (const fileObj of report.files) {
    const dest = safeJoinInside(stagedPath, fileObj.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, fileObj.content, "utf8");
  }

  const vetSummary = {
    source: report.source,
    subpath: report.subpath || "",
    kind: report.kind,
    pinnedSha: report.pinnedSha,
    sha256: report.sha256,
    security: report.security,
    quality: report.quality,
    stagedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(stagedPath, "VET_REPORT.json"), JSON.stringify(vetSummary, null, 2));

  return { stagedPath, report: vetSummary };
}

function collectFilesRecursive(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "VET_REPORT.json" || entry.name === ".provenance.json") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full, base));
    } else if (entry.isFile()) {
      out.push({
        file: path.relative(base, full).replace(/\\/g, "/"),
        content: fs.readFileSync(full, "utf8"),
      });
    }
  }
  return out;
}

export async function installVettedSkill(stagedDir, opts = {}) {
  if (!opts.yes) {
    throw new Error("Explicit confirmation required: pass --yes after reviewing VET_REPORT.json.");
  }
  const absStaged = path.resolve(stagedDir);
  const files = collectFilesRecursive(absStaged);
  const skillMd = files.find((f) => f.file === "SKILL.md");
  if (!skillMd) {
    throw new Error(`No SKILL.md found in staged directory: ${absStaged}`);
  }

  const security = vetSkillSecurity(files);
  if (security.status === "BLOCKED") {
    throw new Error(`Refusing to install BLOCKED skill (${security.criticalCount} critical findings).`);
  }

  const quality = auditSkillQuality(skillMd.content);
  const skillName = (quality.name || path.basename(absStaged))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");

  const home = opts.homeDir || os.homedir();
  const targetRoot = opts.targetRoot
    ? path.resolve(opts.targetRoot)
    : opts.target === "workspace"
      ? path.join(path.resolve(opts.cwd || process.cwd()), ".agents", "skills")
      : path.join(home, ".gemini", "config", "skills");

  const installedPath = safeJoinInside(targetRoot, skillName);
  fs.mkdirSync(installedPath, { recursive: true });

  for (const fileObj of files) {
    const dest = safeJoinInside(installedPath, fileObj.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, fileObj.content, "utf8");
  }

  let priorVet = {};
  const vetReportPath = path.join(absStaged, "VET_REPORT.json");
  if (fs.existsSync(vetReportPath)) {
    try {
      priorVet = JSON.parse(fs.readFileSync(vetReportPath, "utf8"));
    } catch {
      priorVet = {};
    }
  }

  const provenance = {
    source: priorVet.source || absStaged,
    pinnedSha: priorVet.pinnedSha || null,
    sha256: crypto.createHash("sha256").update(skillMd.content).digest("hex"),
    vetStatus: security.status,
    qualityScore: quality.score,
    installedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(installedPath, ".provenance.json"), JSON.stringify(provenance, null, 2));

  return { installedPath, provenance };
}

function parseCli(argv) {
  const opts = {
    mode: "help",
    value: "",
    subpath: "",
    limit: 8,
    target: "global",
    cwd: process.cwd(),
    yes: false,
    noCache: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--search" && i + 1 < argv.length) {
      opts.mode = "search";
      opts.value = argv[++i];
    } else if (arg === "--vet" && i + 1 < argv.length) {
      opts.mode = "vet";
      opts.value = argv[++i];
    } else if (arg === "--stage" && i + 1 < argv.length) {
      opts.mode = "stage";
      opts.value = argv[++i];
    } else if ((arg === "--install" || arg === "--promote") && i + 1 < argv.length) {
      opts.mode = arg === "--promote" ? "promote" : "install";
      opts.value = argv[++i];
    } else if (arg === "--path" && i + 1 < argv.length) {
      opts.subpath = argv[++i];
    } else if (arg === "--limit" && i + 1 < argv.length) {
      opts.limit = Number.parseInt(argv[++i], 10) || 8;
    } else if (arg === "--target" && i + 1 < argv.length) {
      opts.target = argv[++i];
    } else if (arg === "--cwd" && i + 1 < argv.length) {
      opts.cwd = argv[++i];
    } else if (arg === "--yes") {
      opts.yes = true;
    } else if (arg === "--no-cache") {
      opts.noCache = true;
    } else if (arg === "--json") {
      opts.json = true;
    }
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.mode === "help" || !opts.value) {
    console.log(
      [
        "Usage: node fetch-remote-skill.mjs <command>",
        "  --search <query> [--limit 8] [--json]",
        "  --vet <owner/repo[@ref]|url> [--path <subpath>] [--json]",
        "  --stage <owner/repo[@ref]|url> [--path <subpath>] [--json]",
        "  --install <staged-dir> --yes [--target global|workspace] [--cwd <dir>] [--json]",
        "  --promote <cached-dir> [--target global|workspace] [--cwd <dir>] [--json]",
      ].join("\n")
    );
    return;
  }

  let output;
  if (opts.mode === "search") {
    output = await searchRemoteSkills(opts.value, { limit: opts.limit, noCache: opts.noCache });
  } else if (opts.mode === "vet") {
    output = await vetRemoteSkill(opts.value, { subpath: opts.subpath, noCache: opts.noCache });
  } else if (opts.mode === "stage") {
    output = await stageRemoteSkill(opts.value, { subpath: opts.subpath, noCache: opts.noCache });
  } else if (opts.mode === "install" || opts.mode === "promote") {
    output = await installVettedSkill(opts.value, {
      yes: opts.mode === "promote" ? true : opts.yes,
      target: opts.target,
      cwd: opts.cwd,
    });
  }

  if (opts.json) {
    console.log(JSON.stringify(output, null, 2));
    return;
  }

  if (opts.mode === "search") {
    for (const r of output.results) {
      console.log(`- ${r.repo} (*${r.stars}) — ${r.description}`);
      console.log(`  ${r.url}`);
    }
  } else if (opts.mode === "vet") {
    console.log(
      `Source: ${output.source} | SHA: ${output.pinnedSha || "raw"} | Security: ${output.security.status} (${output.security.criticalCount} critical, ${output.security.warningCount} warning) | Quality: ${output.quality.score}/100`
    );
    for (const f of output.security.findings) {
      console.log(`  [${f.severity}] ${f.file}:${f.line} — ${f.rule}`);
    }
    for (const issue of output.quality.issues) {
      console.log(`  [QUALITY] ${issue}`);
    }
  } else if (opts.mode === "stage") {
    console.log(`Staged to: ${output.stagedPath}`);
    console.log(
      `Security: ${output.report.security.status} | Quality: ${output.report.quality.score}/100 | SHA: ${output.report.pinnedSha || "raw"}`
    );
  } else if (opts.mode === "install" || opts.mode === "promote") {
    console.log(`Installed to: ${output.installedPath}`);
    console.log(`Provenance: ${JSON.stringify(output.provenance)}`);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
