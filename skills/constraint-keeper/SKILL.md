---
name: constraint-keeper
description: Use when the user specifies constraints such as "don't touch pricing.js", "leave auth alone", "without breaking tests", or "without adding any new dependencies".
---

# Constraint Keeper

Snapshots exact user constraints plus the starting commit (`HEAD`) and untracked files before editing, then verifies all committed, staged, unstaged, and newly created files against them before finishing.

## Steps

1. Write the raw user request to a temporary file using the host file tool (zero shell interpolation), then capture the baseline:
   ```bash
   node scripts/constraint-keeper.mjs --capture --demand-file /tmp/demand.txt --state-file /tmp/constraints.json --cwd .
   ```
2. Repeat every captured constraint verbatim before editing protected areas.
3. After your final edit (and after any commits during the task), verify all changes since `baseSha` plus untracked files:
   ```bash
   node scripts/constraint-keeper.mjs --verify --state-file /tmp/constraints.json --cwd .
   ```
4. If exit code is non-zero, restore violated files or dependencies before reporting done.
