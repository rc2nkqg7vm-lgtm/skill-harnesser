#!/usr/bin/env node
/**
 * Model Capability Profiles, Official Prompting Family Compiler, and Host Detector:
 * Fixes B12: bare GEMINI_API_KEY env var no longer overrides explicit host sessions.
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const COMPACT_RE =
  /\b(?:mini|nano|micro|tiny|lite|haiku|flash-lite|flash_lite|small|instant|fast|gemma|phi|1b|2b|3b|4b|7b|8b|9b|12b|14b)\b/i;

const REASONING_RE =
  /(?:^|[-_\s(/])(o1|o3|o4|r1|qwq|reasoner|thinking|opus|pro|ultra|max|hydrogen|high|xhigh|405b|671b)(?:$|[-_\s)/])/i;

const PROFILE_PRESETS = {
  compact: { profile: "compact", maxCore: 2, maxRules: 2, maxAgents: 0, useSubagents: false, executionStyle: "sequential-checklist" },
  balanced: { profile: "balanced", maxCore: 3, maxRules: 3, maxAgents: 2, useSubagents: true, executionStyle: "progressive-disclosure" },
  reasoning: { profile: "reasoning", maxCore: 4, maxRules: 4, maxAgents: 4, useSubagents: true, executionStyle: "parallel-premortem-staged" },
};

export function resolveEnvModelHint() {
  return (
    process.env.SKILL_HARNESSER_MODEL ||
    process.env.LLM_MODEL ||
    process.env.ANTHROPIC_MODEL ||
    process.env.OPENAI_MODEL ||
    process.env.GEMINI_MODEL ||
    ""
  ).trim();
}

export function detectModelFamily(modelInput = "", profile = "balanced") {
  const lower = String(modelInput || "").toLowerCase();
  if (/\b(?:claude|sonnet|opus|haiku)\b/.test(lower)) return "anthropic-claude";
  if (/\b(?:deepseek-r1|reasoner|qwq)\b/.test(lower)) return "deepseek-r1";
  if (/(?:^|[-_\s/])(?:o1|o3|o4)(?:$|[-_\s/])/.test(lower) || (/gpt-5/.test(lower) && /thinking|reason|pro/.test(lower))) {
    return "openai-reasoning";
  }
  if (/\b(?:gpt-(?:3|4|5)[a-z0-9.-]*|chatgpt|codex|deepseek|grok|mistral|codestral|kimi|glm)\b/.test(lower)) {
    return "openai-gpt";
  }
  if (/\b(?:gemini|hydrogen|helium|neon|carbon)\b/.test(lower)) return "google-gemini";
  if (profile === "compact" || /\b(?:phi|gemma)\b/.test(lower)) return "open-compact";
  return "openai-gpt";
}

export function inferModelProfile(modelInput = "", opts = {}) {
  const rawModel = (modelInput || resolveEnvModelHint() || "auto").trim();
  const normalized = rawModel.toLowerCase();
  let chosen = "balanced";

  if (opts.profile && PROFILE_PRESETS[opts.profile]) {
    chosen = opts.profile;
  } else if (rawModel && normalized !== "auto") {
    const isOpenAiReasoningMini = /(?:^|[-_\s(/])(?:o1|o3|o4)[-_]?mini\b/i.test(normalized);
    if (REASONING_RE.test(normalized) || isOpenAiReasoningMini) chosen = "reasoning";
    else if (COMPACT_RE.test(normalized)) chosen = "compact";
  }

  const preset = { ...PROFILE_PRESETS[chosen] };
  if (opts.noSubagents || (Number.isFinite(opts.contextK) && opts.contextK > 0 && opts.contextK <= 32)) {
    preset.useSubagents = false;
    preset.maxAgents = 0;
  }

  return {
    modelInput: rawModel,
    modelFamily: detectModelFamily(rawModel, preset.profile),
    ...preset,
  };
}

export function detectHostRuntime(env = process.env, cwd = process.cwd()) {
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT || env.CLAUDE_SKILL_DIR) {
    return { host: "claude-code", hasSubagents: true, hasPreToolUseHook: true };
  }
  if (env.CURSOR_TRACE_ID || env.CURSOR_AGENT || fs.existsSync(path.join(cwd, ".cursor"))) {
    return { host: "cursor", hasSubagents: false, hasPreToolUseHook: false };
  }
  if (env.ANTIGRAVITY_CLI || env.ANTIGRAVITY_AGENT || fs.existsSync(path.join(cwd, ".gemini"))) {
    return { host: "antigravity", hasSubagents: true, hasPreToolUseHook: false };
  }
  if (env.CODEX_CLI || env.CODEX_HOME) {
    return { host: "codex", hasSubagents: true, hasPreToolUseHook: false };
  }
  // B12 fix: Require GEMINI_CLI explicitly — a bare GEMINI_API_KEY env var is just an API credential
  if (env.GEMINI_CLI) {
    return { host: "gemini-cli", hasSubagents: false, hasPreToolUseHook: false };
  }
  return { host: "cli", hasSubagents: false, hasPreToolUseHook: false };
}

export function compileModelPromptAdapter(modelProfile = {}, payload = {}) {
  const family = modelProfile.modelFamily || detectModelFamily(modelProfile.modelInput, modelProfile.profile);
  const goal = payload.goal || "";
  const contextItems = payload.contextItems || [];
  const recipe = payload.positiveRecipe || [];
  const hardGates = payload.hardGates || [];
  const effort = payload.thinkingEffort || (modelProfile.profile === "reasoning" ? "high" : "medium");

  if (family === "anthropic-claude") {
    return {
      family,
      guideRules: ["XML structure (<context>, <recipe>, <hard_gates>, <task>); context first, directive last."],
      compiledPrompt: [
        `<context>\n${contextItems.join("\n") || "Use repository stack."}\n</context>`,
        recipe.length ? `<recipe>\n${recipe.map((r, i) => `${i + 1}. ${r}`).join("\n")}\n</recipe>` : "",
        hardGates.length ? `<hard_gates>\n${hardGates.map((g) => `- ${g}`).join("\n")}\n</hard_gates>` : "",
        `<task>\n${goal}\n</task>`,
      ].filter(Boolean).join("\n\n"),
    };
  }
  if (family === "openai-reasoning") {
    return {
      family,
      reasoningEffort: effort,
      guideRules: ["Zero-shot specification without CoT narration scaffolding."],
      compiledPrompt: `### Goal\n${goal}\n\n### Constraints & Gates\n${[...hardGates, ...recipe].map((x) => `- ${x}`).join("\n") || "- Verify cleanly."}\n\n### Context\n"""\n${contextItems.join("\n")}\n"""`,
    };
  }
  if (family === "deepseek-r1") {
    return {
      family,
      guideRules: ["Zero-shot without 'step-by-step' narration; repeat critical invariants in user turn."],
      compiledPrompt: [
        `Task: ${goal}`,
        hardGates.length ? `Critical Invariants:\n${hardGates.map((g) => `* ${g}`).join("\n")}` : "",
        recipe.length ? `Recipe:\n${recipe.map((r) => `* ${r}`).join("\n")}` : "",
        contextItems.length ? `Context:\n${contextItems.join("\n")}` : "",
      ].filter(Boolean).join("\n\n"),
    };
  }
  if (family === "google-gemini") {
    return {
      family,
      guideRules: ["Persona -> Prioritized Rules -> Context -> Anchored Task."],
      compiledPrompt: `Persona: Principal Engineer.\n\nPrioritized Rules:\n${[...hardGates, ...recipe].map((x, i) => `${i + 1}. ${x}`).join("\n") || "1. Implement and verify."}\n\nContext:\n${contextItems.join("\n")}\n\nBased on the context above, execute: ${goal}`,
    };
  }
  if (family === "open-compact") {
    return {
      family,
      guideRules: ["Sequential 3-step checklist only; zero parallel subagents."],
      compiledPrompt: `Goal: ${goal}\nSteps:\n${[...recipe, ...hardGates].slice(0, 3).map((x, i) => `${i + 1}. ${x}`).join("\n") || "1. Inspect.\n2. Edit.\n3. Verify."}`,
    };
  }
  return {
    family: "openai-gpt",
    guideRules: ["Instructions top-loaded with triple-quote delimiters."],
    compiledPrompt: `### Instructions\n${goal}\n${recipe.map((r, i) => `${i + 1}. ${r}`).join("\n")}\n\n### Context\n"""\n${contextItems.join("\n")}\n"""`,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const argv = process.argv.slice(2);
  let model = "auto";
  let goalFile = "";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--model" && i + 1 < argv.length) model = argv[++i];
    else if (argv[i] === "--demand-file" && i + 1 < argv.length) goalFile = argv[++i];
  }
  const goal = goalFile ? fs.readFileSync(path.resolve(goalFile), "utf8") : "Plan and verify task.";
  const profile = inferModelProfile(model);
  console.log(JSON.stringify({ hostRuntime: detectHostRuntime(), profile, adapter: compileModelPromptAdapter(profile, { goal }) }, null, 2));
}
