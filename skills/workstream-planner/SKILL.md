---
name: workstream-planner
description: Use when coordinating multi-subsystem changes across DB migrations, APIs, and UI, dispatching subagents, scanning repo smells, or formatting prompts for Claude, OpenAI o-series, Gemini, or DeepSeek.
---

# Workstream Planner & Model Profiles

Builds topologically ordered subagent dispatch waves (ensuring database migrations finish before dependent API waves), reports fd-safe repository smells (`GOD_FILE`, `CLIENT_SECRET_ENV`), and formats structured prompt adapters per model family ([model-prompt-guides.md](../../references/model-prompt-guides.md)) without bare-API-key host misdetection.

## Steps

1. Write the multi-subsystem request cleanly using the host file tool, then run:
   ```bash
   node scripts/workstream-planner.mjs --demand-file /tmp/demand.txt --cwd . --model auto
   ```
2. Dispatch subagents strictly in the printed `Dispatch Waves` order and inspect every reported `Repo Smells` item before claiming done.
