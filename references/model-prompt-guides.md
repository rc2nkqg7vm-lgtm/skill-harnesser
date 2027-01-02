# Per-Model Official Prompting Adapters (`model-profiles.mjs` V7)

`compileModelPromptAdapter(modelProfile, payload)` formats the compiled harness brief according to the target model family's verified prompting guide—while enforcing **positive structural recipes** for shaping tasks and **strict hard gates** for safety/security discipline:

| Model Family | Triggers | Structural Rules Applied |
| :--- | :--- | :--- |
| **`anthropic-claude`** | `claude-4.6/4.5/3.7*`, `sonnet`, `opus`, `haiku` | XML-delimited `<context>`, `<recipe>`, `<hard_gates>`, `<task>`; long skill/repo data placed first, concrete task directive last; positive shaping recipes. |
| **`openai-reasoning`** | `o1*`, `o3*`, `o4*` (`o4-mini`), `gpt-5-pro`/`thinking` | Zero CoT micromanagement (omits `"think step-by-step"`), crisp zero-shot goal & boundaries, delimiter blocks, maps complexity -> `reasoningEffort`. |
| **`openai-gpt`** | `gpt-5*`, `gpt-4.1*`, `gpt-4o*`, `codex`, `deepseek-v3`/`chat`, `grok*`, `mistral*`, large `qwen`/`llama` (`>=70B`), `kimi`, `glm` | Instructions top-loaded, `###` / triple-quote delimiters, explicit output length/schema rules, deliberate pre-check prompt. |
| **`google-gemini`** | `gemini-3*`, `gemini-2.5*`, `neon`, `carbon`, `hydrogen`, `helium` | Persona -> Prioritized Instructions (descending importance) -> Context -> *"Based on the context above..."* anchor + explicit VPU/APU multimodal cross-references. |
| **`deepseek-r1`** | `deepseek-r1`, `reasoner`, `qwq`, `*-thinking` | Never forces `"step-by-step"` (protects native `<think>`), zero-shot over few-shot, repeats critical invariants inside the user prompt. |
| **`open-compact`** | `*-mini` (non-o-series), `*-nano`, `*-lite`, `phi`, `gemma`, small `qwen`/`llama` (`<=14B`) | Literal 3-step sequential checklist only (`maxCore <= 2`, `0` subagents), zero raw multi-file markdown dumps. |
