import { createAnthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { GameMasterConfig, ModelRef, RoleName } from "@desk/contracts";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** A problem with keys or settings, as opposed to a failed request. Never worth retrying unchanged. */
export class SetupError extends Error {}

export type ProviderOptions = Record<string, Record<string, string | number | boolean | null>>;

export type ResolvedModel = {
  model: LanguageModel;
  /**
   * The provider's own web search, where it has one that runs on its servers. Only the
   * researcher is offered it. Typed loosely: it is passed straight through to the tool loop.
   */
  webSearch?: (maxUses: number) => unknown;
  /** Per-request settings for this provider and role. */
  providerOptions: ProviderOptions;
  /**
   * Room for the reply, thinking included. Set for Claude, which needs a limit; left to the
   * server elsewhere, because local models often have small windows and reject a large one.
   */
  maxOutputTokens?: number;
};

export type Effort = "low" | "medium" | "high";

/**
 * How hard each role should think on Claude. Opus 5.6 and Sonnet 5.6 default to "medium" and
 * cannot have thinking switched off, so effort is the only lever and is always set explicitly.
 * The quick roles sit between the player's keystrokes, so they run at "low".
 */
export const EFFORT: Record<RoleName | "connection", Effort> = {
  referee: "high",
  narrator: "medium",
  interpreter: "low",
  ask: "low",
  reveal: "low",
  // Reading sources and weighing them is real work; folding a chapter is careful copying.
  researcher: "medium",
  chronicler: "low",
  connection: "low",
};

/** Models whose safety classifiers can stop a reply and which accept a server-side fallback. */
const HAS_FALLBACK = /^claude-(opus|sonnet)-5-[56]$/;

export function resolveModel(ref: ModelRef, config: GameMasterConfig, role: RoleName | "connection"): ResolvedModel {
  switch (ref.provider) {
    case "anthropic": {
      const apiKey = config.getKey("anthropic");
      if (!apiKey) throw new SetupError("No Anthropic API key is saved. Add one in Settings.");
      // No sampling settings, no thinking setting, no forced tool choice: the current Claude
      // models reject all three. Thinking runs adaptively by default.
      const options: AnthropicLanguageModelOptions = { effort: EFFORT[role] };
      if (HAS_FALLBACK.test(ref.model)) options.fallbacks = "default";
      const provider = createAnthropic({ apiKey });
      return {
        model: provider(ref.model),
        ...(role === "researcher" ? { webSearch: (maxUses: number) => anthropicWebSearch(provider, ref.model, maxUses) } : {}),
        providerOptions: { anthropic: options as ProviderOptions[string] },
        maxOutputTokens: role === "referee" ? 32_000 : role === "connection" ? 2_000 : 16_000,
      };
    }
    case "openrouter": {
      const apiKey = config.getKey("openrouter");
      if (!apiKey) throw new SetupError("No OpenRouter API key is saved. Add one in Settings.");
      return compatible("openrouter", OPENROUTER_BASE_URL, apiKey, ref.model, { "X-Title": "Campaign Desk" });
    }
    case "custom": {
      const baseURL = config.settings.customBaseUrl?.trim();
      if (!baseURL) throw new SetupError("No address is set for the custom provider. Add its base URL in Settings.");
      // Local servers such as LM Studio or Ollama need no key.
      return compatible("custom", baseURL.replace(/\/+$/, ""), config.getKey("custom") || undefined, ref.model);
    }
    case "fake":
      throw new SetupError("The placeholder game master does not call a model.");
  }
}

/** Claude 4.6 and later take the current web search tool; older models keep the first version. */
function takesCurrentWebSearch(model: string): boolean {
  const m = /^claude-[a-z]+-(\d+)(?:-(\d+))?$/.exec(model);
  if (!m) return false;
  const major = Number(m[1]);
  return major > 4 || (major === 4 && Number(m[2] ?? 0) >= 6);
}

/**
 * Anthropic's server-side web search. Called directly (no code-execution filtering), so every
 * result block comes back in the reply and the app can check cited addresses against it.
 */
function anthropicWebSearch(provider: ReturnType<typeof createAnthropic>, model: string, maxUses: number): unknown {
  const args = { maxUses };
  return takesCurrentWebSearch(model) ? provider.tools.webSearch_20260318({ ...args, allowedCallers: ["direct"] }) : provider.tools.webSearch_20250305(args);
}

function compatible(name: string, baseURL: string, apiKey: string | undefined, model: string, headers?: Record<string, string>): ResolvedModel {
  const provider = createOpenAICompatible({ name, baseURL, apiKey, headers, includeUsage: true, supportsStructuredOutputs: true });
  // Not strict: the contract schemas have optional fields, which strict mode forbids.
  return { model: provider.chatModel(model), providerOptions: { [name]: { strictJsonSchema: false } } };
}
