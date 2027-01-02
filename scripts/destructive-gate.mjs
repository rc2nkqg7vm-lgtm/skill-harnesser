#!/usr/bin/env node
/**
 * Destructive Command Gate (Fail-Closed Pre-Command Guard):
 * Target Runtimes: Claude Code (`PreToolUse` Bash hook) and Antigravity / POSIX / PowerShell CLIs.
 *
 * Security Invariants:
 * - Only single, unchained read-only commands are auto-allowed (`ALLOW`).
 * - `npm test` and arbitrary scripts/runners are NEVER auto-allowed.
 * - Any shell chaining/nesting (`&&`, `||`, `;`, `|`, `$(...)`, backticks, redirection) forces confirmation.
 * - `--force-with-lease` still requires confirmation (rewrites remote history).
 * - Any parser error, missing command, or unexpected exception FAILS CLOSED (exit code 2).
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ALLOW_SINGLE_RE =
  /^(?:git[ \t]+(?:status|diff|log|show|rev-parse)(?:[ \t]+[^ \t\r\n;&|`$<>][^\r\n;&|`$<>]*)?|git[ \t]+branch(?:[ \t]+(?:--show-current|--list|-a|-r|--all))?|ls(?:[ \t]+[^ \t\r\n;&|`$<>][^\r\n;&|`$<>]*)?|pwd|dir|which[ \t]+[a-z0-9_.-]+|where[ \t]+[a-z0-9_.-]+|(?:node|git)[ \t]+(?:--version|-v))$/i;

const DESTRUCTIVE_RULES = [
  {
    id: "GIT_FORCE_WITH_LEASE",
    reason: "History rewrite via --force-with-lease: confirm target branch (never blind-push shared main/master).",
    test: (cmd) => /\bgit[ \t]+push\b/i.test(cmd) && /(?:^|\s)--force-with-lease(?:=|\s|$)/i.test(cmd),
  },
  {
    id: "GIT_FORCE_PUSH",
    reason: "Destructive Git force push (--force, -f, or +refspec) can erase remote commits.",
    test: (cmd) =>
      /\bgit[ \t]+push\b/i.test(cmd) &&
      (/(?:^|\s)--force(?!=|-with-lease)(?:\s|$)/i.test(cmd) ||
        /(?:^|\s)-[a-zA-Z]*f[a-zA-Z]*(?:\s|$)/.test(cmd) ||
        /(?:^|\s)\+[a-zA-Z0-9_./-]+(?::[a-zA-Z0-9_./-]+)?(?:\s|$)/.test(cmd)),
  },
  {
    id: "GIT_HARD_RESET_OR_CLEAN",
    reason: "Destructive Git working-tree/history command (reset --hard, clean -f, branch -D, checkout -- .).",
    test: (cmd) =>
      /\bgit[ \t]+reset\b[^\r\n]*--hard\b/i.test(cmd) ||
      /\bgit[ \t]+clean\b[^\r\n]*\s-[a-zA-Z]*f/i.test(cmd) ||
      /\bgit[ \t]+branch\b[^\r\n]*\s-D\b/.test(cmd) ||
      /\bgit[ \t]+checkout\b[^\r\n]*--\s+\.(?:\s|$)/.test(cmd),
  },
  {
    id: "SHELL_RECURSIVE_DELETE",
    reason: "Recursive forced filesystem deletion (rm -rf / Remove-Item -Recurse -Force).",
    test: (cmd) =>
      /(?:^|\s)rm[ \t]+[^\r\n]*(?:--recursive[^\r\n]*--force|-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b/i.test(cmd) ||
      (/\brm\b/i.test(cmd) && /(?:^|\s)-[a-zA-Z]*r\b/i.test(cmd) && /(?:^|\s)-[a-zA-Z]*f\b/i.test(cmd)) ||
      (/\bRemove-Item\b/i.test(cmd) && /-Recurse\b/i.test(cmd) && /-Force\b/i.test(cmd)),
  },
  {
    id: "SQL_DESTRUCTIVE",
    reason: "Destructive SQL statement (DROP, TRUNCATE, or unqualified DELETE FROM).",
    test: (cmd) =>
      /\bDROP[ \t]+(?:TABLE|DATABASE|SCHEMA|INDEX|VIEW)\b/i.test(cmd) ||
      /\bTRUNCATE\b/i.test(cmd) ||
      /\bDELETE[ \t]+FROM[ \t]+[a-z0-9_."`[\]-]+(?=[ \t]*(?:;|$|['"]))(?![^\r\n]*\bWHERE\b)/i.test(cmd),
  },
  {
    id: "DISK_FORMAT_OR_WIPE",
    reason: "Raw block-device or wipe operation (mkfs / dd to /dev).",
    test: (cmd) => /\bmkfs(?:\.[a-z0-9]+)?\b/i.test(cmd) || /\bdd\b[^\r\n]*\bof=\/dev\//i.test(cmd),
  },
];

/**
 * Checks whether command contains unquoted shell chaining, pipes, subshells, or redirection.
 */
export function hasUnquotedShellMeta(cmd = "") {
  let quote = "";
  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i];
    const next = cmd[i + 1] || "";
    if (ch === "\\" && quote !== "'") {
      i += 1;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "&" || ch === "`" || ch === ">") {
      return true;
    }
    if (ch === "$" && next === "(") return true;
    if ((ch === "<" || ch === ">") && next === "(") return true;
  }
  return false;
}

export function evaluateCommandSafety(rawCommand) {
  if (typeof rawCommand !== "string" || !rawCommand.trim()) {
    return {
      decision: "REQUIRE_CONFIRM",
      matchedRules: ["EMPTY_OR_INVALID_COMMAND"],
      reasons: ["Empty or non-string command — failing closed."],
    };
  }

  const cmd = rawCommand.trim();
  const matchedRules = [];
  const reasons = [];

  for (const rule of DESTRUCTIVE_RULES) {
    if (rule.test(cmd)) {
      matchedRules.push(rule.id);
      reasons.push(rule.reason);
    }
  }

  if (matchedRules.length > 0) {
    return { decision: "REQUIRE_CONFIRM", matchedRules, reasons };
  }

  const hasMeta = hasUnquotedShellMeta(cmd);
  if (hasMeta) {
    return {
      decision: "REQUIRE_CONFIRM",
      matchedRules: ["UNQUOTED_SHELL_CHAIN_OR_SUBSHELL"],
      reasons: ["Command contains chained operators, pipes, subshells, or redirections — require confirmation."],
    };
  }

  if (ALLOW_SINGLE_RE.test(cmd)) {
    return { decision: "ALLOW", matchedRules: [], reasons: [] };
  }

  return {
    decision: "REQUIRE_CONFIRM",
    matchedRules: [],
    reasons: ["Command is not on the strict read-only allowlist — require confirmation."],
  };
}

/**
 * Claude Code PreToolUse hook contract (reads tool_input.command from JSON stdin).
 * Fails closed (exitCode 2) on malformed input or errors.
 */
export function runClaudePreToolUseHook(rawInputJson, { strictDeny = false } = {}) {
  try {
    const parsed = JSON.parse(String(rawInputJson || ""));
    const toolName = String(parsed?.tool_name || "");
    if (toolName && !/^(?:Bash|Shell|RunCommand|run_command|Terminal)$/i.test(toolName)) {
      return { exitCode: 0, output: {} };
    }
    const cmd = parsed?.tool_input?.command ?? parsed?.tool_input?.CommandLine;
    const verdict = evaluateCommandSafety(cmd);
    if (verdict.decision === "ALLOW") {
      return { exitCode: 0, output: { decision: "allow" } };
    }
    return {
      exitCode: 2,
      output: {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: strictDeny ? "deny" : "ask",
          permissionDecisionReason: verdict.reasons.join(" "),
        },
      },
    };
  } catch (err) {
    return {
      exitCode: 2,
      output: {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: `destructive-gate failed closed on hook input error: ${err.message}`,
        },
      },
    };
  }
}

function parseCli(argv) {
  const opts = { hook: "", commandFile: "", command: "", strictDeny: false, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--hook" && i + 1 < argv.length) opts.hook = argv[++i];
    else if (arg === "--command-file" && i + 1 < argv.length) opts.commandFile = argv[++i];
    else if (arg === "--command" && i + 1 < argv.length) opts.command = argv[++i];
    else if (arg === "--strict-deny") opts.strictDeny = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
  }
  return opts;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const opts = parseCli(process.argv.slice(2));
    if (opts.help) {
      console.log(
        [
          "Usage: node scripts/destructive-gate.mjs [options]",
          "  --hook claude-code        Read Claude Code PreToolUse JSON from stdin (fail-closed exit 2)",
          "  --command-file <path>     Evaluate command stored in file cleanly without shell quoting",
          "  --strict-deny             Emit deny instead of ask for blocked hook commands",
        ].join("\n")
      );
      process.exit(0);
    }

    if (opts.hook === "claude-code") {
      const stdinText = fs.readFileSync(0, "utf8");
      const res = runClaudePreToolUseHook(stdinText, { strictDeny: opts.strictDeny });
      if (Object.keys(res.output).length > 0) {
        console.log(JSON.stringify(res.output));
      }
      process.exit(res.exitCode);
    }

    const cmdText = opts.commandFile ? fs.readFileSync(path.resolve(opts.commandFile), "utf8") : opts.command;
    const verdict = evaluateCommandSafety(cmdText);
    console.log(JSON.stringify(verdict, null, 2));
    process.exit(verdict.decision === "ALLOW" ? 0 : 2);
  } catch (err) {
    console.error(JSON.stringify({ decision: "REQUIRE_CONFIRM", error: `Fail-closed error: ${err.message}` }));
    process.exit(2);
  }
}
