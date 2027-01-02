---
name: destructive-gate
description: Use when running database drops, force pushes, recursive deletes, hard resets, chained shell commands, or setting up Claude Code PreToolUse / Antigravity pre-command safety hooks.
---

# Destructive Gate

Fail-closed command check for **Claude Code** (`PreToolUse` Bash hook) and **Antigravity / POSIX / PowerShell CLI** agents. Only strictly single, unchained read-only commands (`git status`, `git diff`, `git log`, `git branch --show-current`, `ls`, `pwd`) are allowed automatically. Package scripts like `npm test`, chained commands (`&&`, `|`, `;`, `$(...)`), and history rewrites including `--force-with-lease` require human confirmation.

## Steps

1. Write the candidate command cleanly with the host file tool (never via shell double quotes or `echo "..."`), then run:
   ```bash
   node scripts/destructive-gate.mjs --command-file /tmp/cmd.txt
   ```
2. For **Claude Code** `PreToolUse` hooks, wire stdin JSON cleanly:
   ```bash
   node scripts/destructive-gate.mjs --hook claude-code
   ```
3. If the gate exits with code `2` or fails to parse input, **stop and ask the user** via the host permission prompt before executing. Never bypass or retry with rewritten syntax.
