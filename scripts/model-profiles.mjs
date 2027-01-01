/**
 * Model-agnostic capability classifier & Official Prompt-Family Compiler (V6).
 * Infers compact/balanced/reasoning capacity AND emits provider-tuned prompt
 * formats grounded in Anthropic, OpenAI (GPT + o-series), Gemini, DeepSeek-R1,
 * and open-weight compact best practices.
 */

const COMPACT_RE =
  /\b(mini|nano|micro|tiny|lite|haiku|flash-lite|flash_lite|small|instant|fast|gemma|phi|1b|2b|3b|4b|7b|8b|9b|12b|14b)\b/i;

const REASONING_RE =
  /(?:^|[-_\s(/])(o1|o3|o4|r1|qwq|reasoner|thinking|opus|pro|ultra|max|hydrogen|high|xhigh|405b|671b)(?:$|[-_\s)/])/i;

const PROFILE_PRESETS = {
  compact: {
    profile: "compact",
    maxCore: 2,
    maxRules: 2,
    maxAgents: 0,
    useSubagents: false,
    executionStyle: "sequential-checklist",
    contextStrategy: "inspect-brief-only-one-skill-per-phase",
  },
  balanced: {
    profile: "balanced",
    maxCore: 3,
    maxRules: 3,
    maxAgents: 2,
    useSubagents: true,
    executionStyle: "progressive-disclosure",
    contextStrategy: "inspect-first-load-active-branch-refs",
  },
  reasoning: {
    profile: "reasoning",
    maxCore: 4,
    maxRules: 4,
    maxAgents: 4,
    useSubagents: true,
    executionStyle: "parallel-premortem-staged",
    contextStrategy: "full-harness-plus-parallel-specialist-review",
  },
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
  const lower = (modelInput || "").toLowerCase();
  if (/\b(claude|sonnet|opus|haiku)\b/.test(lower)) return "anthropic-claude";
  if (/\b(deepseek-r1|reasoner|qwq)\b/.test(lower) || (/\b(kimi|glm|minimax)\b/.test(lower) && /\b(thinking|r1|reason)\b/.test(lower))) {
    return "deepseek-r1";
  }
  if (/(?:^|[-_\s/])(o1|o3|o4)(?:$|[-_\s/])/.test(lower) || (/gpt-5/.test(lower) && /thinking|reason|pro/.test(lower))) {
    return "openai-reasoning";
  }
  if (/\b(?:gpt-(?:3|4|5)[a-z0-9.-]*|chatgpt|codex|deepseek(?:[- ]?(?:chat|v[23](?:\.\d+)?))?|grok|mistral|codestral|devstral|command|kimi|glm|minimax)\b/.test(lower)) {
    return profile === "compact" && /\bmini\b|\bfast\b/i.test(lower) && !/\bgpt-/.test(lower)
      ? "open-compact"
      : "openai-gpt";
  }
  if (/\b(gemini|hydrogen|helium|neon|carbon|palm)\b/.test(lower)) return "google-gemini";
  if (profile === "compact" || /\b(phi|gemma)\b/.test(lower)) return "open-compact";
  if (/\b(qwen|llama)\b/.test(lower)) return profile === "compact" ? "open-compact" : "openai-gpt";
  return "openai-gpt";
}

export function inferModelProfile(modelInput = "", opts = {}) {
  const rawModel = (modelInput || resolveEnvModelHint() || "auto").trim();
  const normalized = rawModel.toLowerCase();
  const reasons = [];

  let chosen = "balanced";

  if (opts.profile && PROFILE_PRESETS[opts.profile]) {
    chosen = opts.profile;
    reasons.push(`explicit profile '${opts.profile}'`);
  } else if (Number.isFinite(opts.contextK) && opts.contextK > 0 && opts.contextK <= 32) {
    chosen = "compact";
    reasons.push(`constrained context window (${opts.contextK}K <= 32K)`);
  } else if (rawModel && normalized !== "auto") {
    const isOSeriesReasoning = /(?:^|[-_\s/])(o1|o3|o4)(?:$|[-_\s/])/i.test(normalized);
    if (isOSeriesReasoning || (REASONING_RE.test(normalized) && !/\b(lite|flash-lite|nano|mini|small|instant|fast|1b|2b|3b|4b|7b|8b)\b/i.test(normalized))) {
      chosen = "reasoning";
      reasons.push(`reasoning/frontier trait detected in '${rawModel}'`);
    } else if (COMPACT_RE.test(normalized) && !/\b(70b|72b|120b|235b|405b|480b|671b)\b/i.test(normalized)) {
      chosen = "compact";
      reasons.push(`compact/fast model trait detected in '${rawModel}'`);
    } else {
      chosen = "balanced";
      reasons.push(`generalist/unknown model '${rawModel}' routed to balanced default`);
    }
  } else {
    reasons.push("no model hint provided; using model-independent balanced profile");
  }

  const preset = { ...PROFILE_PRESETS[chosen] };

  if (Number.isFinite(opts.contextK) && opts.contextK > 0 && opts.contextK <= 32) {
    preset.maxCore = Math.min(preset.maxCore, 2);
    preset.maxRules = Math.min(preset.maxRules, 2);
    preset.useSubagents = false;
    preset.maxAgents = 0;
  }

  if (opts.noSubagents) {
    preset.useSubagents = false;
    preset.maxAgents = 0;
    reasons.push("subagents disabled by runtime constraint");
  }

  const modelFamily = detectModelFamily(rawModel, preset.profile);

  return {
    modelInput: rawModel,
    modelFamily,
    ...preset,
    reasons,
  };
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
      guideRules: [
        "Use XML structure (<context>, <recipe>, <hard_gates>, <task>); place context first, directive last; use positive recipes for shaping.",
      ],
      compiledPrompt: [
        `<context>\n${contextItems.join("\n") || "Use workspace-detected stack."}\n</context>`,
        recipe.length ? `<recipe>\n${recipe.map((r, i) => `${i + 1}. ${r}`).join("\n")}\n</recipe>` : "",
        hardGates.length ? `<hard_gates>\n${hardGates.map((g) => `- ${g}`).join("\n")}\n</hard_gates>` : "",
        `<task>\n${goal}\n</task>`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (family === "openai-reasoning") {
    return {
      family,
      reasoningEffort: effort,
      guideRules: [
        "Zero-shot direct specification; omit chain-of-thought narration instructions; rely on native internal reasoning with explicit delimiter bounds.",
      ],
      compiledPrompt: [
        `### Goal\n${goal}`,
        `### Constraints & Gates\n${[...hardGates, ...recipe].map((x) => `- ${x}`).join("\n") || "- Verify build/tests cleanly."}`,
        `### Context\n"""\n${contextItems.join("\n")}\n"""`,
      ].join("\n\n"),
    };
  }

  if (family === "deepseek-r1") {
    return {
      family,
      guideRules: [
        "Keep zero-shot and avoid 'think step-by-step' scaffolding; repeat critical safety/invariants directly inside user turn; preserve generous output budget.",
      ],
      compiledPrompt: [
        `Task: ${goal}`,
        hardGates.length ? `Critical Invariants (User-Turn Locked):\n${hardGates.map((g) => `* ${g}`).join("\n")}` : "",
        recipe.length ? `Target Output Recipe:\n${recipe.map((r) => `* ${r}`).join("\n")}` : "",
        contextItems.length ? `Context:\n${contextItems.join("\n")}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (family === "google-gemini") {
    return {
      family,
      guideRules: [
        "Modular layout: Role -> Prioritized Rules (descending) -> Context + Multimodal refs -> Anchored Task ('Based on the context above...').",
      ],
      compiledPrompt: [
        "Persona: Principal Full-Stack & Verification Engineer.",
        `Prioritized Rules:\n${[...hardGates, ...recipe].map((x, i) => `${i + 1}. ${x}`).join("\n") || "1. Implement cleanly and verify."}`,
        `Context:\n${contextItems.join("\n")}`,
        `Based on the context above, execute: ${goal}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (family === "open-compact") {
    return {
      family,
      guideRules: [
        "Compact sequential checklist (max 3 numbered steps); zero parallel subagents; inspect one active skill brief at a time.",
      ],
      compiledPrompt: [
        `Goal: ${goal}`,
        `Steps:\n${[...recipe, ...hardGates].slice(0, 3).map((x, i) => `${i + 1}. ${x}`).join("\n") || "1. Inspect files.\n2. Apply fix.\n3. Run tests."}`,
      ].join("\n"),
    };
  }

  // openai-gpt standard
  return {
    family: "openai-gpt",
    guideRules: [
      "Top-loaded instructions with triple-quote delimiters, explicit format constraints, and a final verification step.",
    ],
    compiledPrompt: [
      `### Instructions\n${goal}\n${recipe.map((r, i) => `${i + 1}. ${r}`).join("\n")}`,
      hardGates.length ? `### Hard Gates\n${hardGates.map((g) => `- ${g}`).join("\n")}` : "",
      `### Context\n"""\n${contextItems.join("\n")}\n"""`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}
