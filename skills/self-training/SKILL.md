---
name: self-training
description: Use when calibrating user-isolated routing weights from verified test outcomes or explicit human feedback while blocking auto-guesses, secrets, trivial edits, and regression drops.
---

# Guarded Self-Training

Trains per-user adaptation weights out-of-tree (`~/.cache/skill-harnesser/users/<hash>/brain-weights.json`) without ever touching shipped repository weights. Rejects auto-guesses, trivial typo edits, unconfirmed destructive commands, and duplicate spam floods; scrubs DB URIs and tokens before logging; and automatically rolls back candidate weights if any held-out routing safety check degrades.

## Steps

1. Record verified feedback JSON (`outcomeSource: "ci-verified"` or `"human-feedback"`, never `"auto-guess"`) via the host file tool.
2. Run guarded calibration for an isolated user profile:
   ```bash
   node scripts/self-trainer.mjs --user-id local-dev --sample-file /tmp/verified-outcomes.json
   ```
3. Check the output summary (`acceptedCount`, `rejectedCount`, `rolledBack: false`) before keeping the calibrated user weights.
