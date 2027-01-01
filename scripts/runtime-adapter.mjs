/**
 * Universal AI host runtime adapter for skill-harnesser.
 * Detects the active AI app/environment (Antigravity, Claude Code, Cursor, Codex,
 * Windsurf, OpenCode, Gemini CLI, or shell-free chat) and parses Cursor .mdc rules.
 */

import fs from "node:fs";
import path from "node:path";

const HOST_CAPABILITIES = {
  "chat-only": { host: "chat-only", hasShell: false, hasSubagents: false, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  antigravity: { host: "antigravity", hasShell: true, hasSubagents: true, hasMarketplaceTool: true, nativeRuleFormat: "markdown" },
  "claude-code": { host: "claude-code", hasShell: true, hasSubagents: true, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  cursor: { host: "cursor", hasShell: true, hasSubagents: false, hasMarketplaceTool: false, nativeRuleFormat: "mdc" },
  codex: { host: "codex", hasShell: true, hasSubagents: true, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  windsurf: { host: "windsurf", hasShell: true, hasSubagents: false, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  opencode: { host: "opencode", hasShell: true, hasSubagents: true, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  "gemini-cli": { host: "gemini-cli", hasShell: true, hasSubagents: false, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  "github-copilot": { host: "github-copilot", hasShell: true, hasSubagents: false, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  cline: { host: "cline", hasShell: true, hasSubagents: false, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
  "generic-cli": { host: "generic-cli", hasShell: true, hasSubagents: true, hasMarketplaceTool: false, nativeRuleFormat: "markdown" },
};

export function detectHostRuntime(env = process.env, cwd = process.cwd(), opts = {}) {
  if (opts.noShell) return { ...HOST_CAPABILITIES["chat-only"] };
  if (opts.host && HOST_CAPABILITIES[opts.host]) return { ...HOST_CAPABILITIES[opts.host] };

  if (env.ANTIGRAVITY_AGENT || env.AGY_CONVERSATION_ID || env.AGY_ACCOUNT) {
    return { ...HOST_CAPABILITIES.antigravity };
  }

  // Disambiguate inherited CLAUDECODE vs active CURSOR workspace/trace
  if ((env.CURSOR_TRACE_ID || env.CURSOR_AGENT) && (!env.CLAUDE_SKILL_DIR || fs.existsSync(path.join(cwd, ".cursor")))) {
    return { ...HOST_CAPABILITIES.cursor };
  }

  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT || env.CLAUDE_SKILL_DIR) {
    return { ...HOST_CAPABILITIES["claude-code"] };
  }

  if (env.CURSOR_TRACE_ID || env.CURSOR_AGENT || fs.existsSync(path.join(cwd, ".cursor"))) {
    return { ...HOST_CAPABILITIES.cursor };
  }

  if (env.CODEX_SANDBOX || env.CODEX_HOME || fs.existsSync(path.join(cwd, ".codex"))) {
    return {
      host: "codex",
      hasShell: true,
      hasSubagents: true,
      hasMarketplaceTool: false,
      nativeRuleFormat: "markdown",
    };
  }

  if (env.WINDSURF_AGENT || fs.existsSync(path.join(cwd, ".windsurf"))) {
    return {
      host: "windsurf",
      hasShell: true,
      hasSubagents: false,
      hasMarketplaceTool: false,
      nativeRuleFormat: "markdown",
    };
  }

  if (env.OPENCODE || fs.existsSync(path.join(cwd, ".opencode"))) {
    return {
      host: "opencode",
      hasShell: true,
      hasSubagents: true,
      hasMarketplaceTool: false,
      nativeRuleFormat: "markdown",
    };
  }

  if (env.GEMINI_CLI || env.GEMINI_API_KEY) {
    return {
      host: "gemini-cli",
      hasShell: true,
      hasSubagents: false,
      hasMarketplaceTool: false,
      nativeRuleFormat: "markdown",
    };
  }

  if (env.GITHUB_COPILOT || env.COPILOT_CLI || fs.existsSync(path.join(cwd, ".github", "copilot-instructions.md"))) {
    return {
      host: "github-copilot",
      hasShell: true,
      hasSubagents: false,
      hasMarketplaceTool: false,
      nativeRuleFormat: "markdown",
    };
  }

  if (env.CLINE_TASK_ID || fs.existsSync(path.join(cwd, ".clinerules"))) {
    return {
      host: "cline",
      hasShell: true,
      hasSubagents: false,
      hasMarketplaceTool: false,
      nativeRuleFormat: "markdown",
    };
  }

  return {
    host: "generic-cli",
    hasShell: true,
    hasSubagents: true,
    hasMarketplaceTool: false,
    nativeRuleFormat: "markdown",
  };
}

export function parseCursorMdc(content) {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { description: "", globs: "", alwaysApply: false, body: normalized };
  }
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    return { description: "", globs: "", alwaysApply: false, body: normalized };
  }
  const block = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).replace(/^\n+/, "");
  const out = { description: "", globs: "", alwaysApply: false, body };

  for (const line of block.split("\n")) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1];
    const val = m[2].trim().replace(/^['"]|['"]$/g, "");
    if (key === "description") out.description = val;
    else if (key === "globs") out.globs = val;
    else if (key === "alwaysApply") out.alwaysApply = val.toLowerCase() === "true";
  }
  return out;
}
