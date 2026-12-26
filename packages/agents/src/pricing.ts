import type { ModelRef, Usage } from "@desk/contracts";

/**
 * USD per million tokens. Checked against platform.claude.com/docs/en/about-claude/pricing
 * on 26 December 2026. Cache writes (5 minute) cost 1.25 times the input price.
 */
export type Price = {
  input: number;
  output: number;
  cacheRead: number;
  /** Some models charge more once the whole prompt passes a size. */
  longPrompt?: { overTokens: number; input: number; output: number; cacheRead: number };
};

const CACHE_WRITE_MULTIPLIER = 1.25;

export const PRICES: Record<string, Price> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    longPrompt: { overTokens: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05 },
  },
};

/** "anthropic/claude-opus-5.6" (OpenRouter style) and "claude-opus-5-6" name the same model. */
export function priceFor(model: string): Price | undefined {
  const bare = model.slice(model.lastIndexOf("/") + 1).replace(/\./g, "-").replace(/:.*$/, "");
  return PRICES[bare];
}

export type TokenCounts = {
  /** All input tokens, including cache reads and cache writes. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

/** Cost of one request. Undefined when the model has no known price. */
export function costUsd(model: string, t: TokenCounts): number | undefined {
  const base = priceFor(model);
  if (!base) return undefined;
  const p = base.longPrompt && t.inputTokens > base.longPrompt.overTokens ? base.longPrompt : base;
  const plain = Math.max(0, t.inputTokens - t.cacheReadTokens - t.cacheWriteTokens);
  const usd =
    (plain * p.input +
      t.cacheWriteTokens * p.input * CACHE_WRITE_MULTIPLIER +
      t.cacheReadTokens * p.cacheRead +
      t.outputTokens * p.output) /
    1_000_000;
  return Math.round(usd * 1e8) / 1e8;
}

export function usageFor(ref: ModelRef, calls: TokenCounts[]): Usage {
  const sum = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
  for (const c of calls) {
    sum.inputTokens += c.inputTokens;
    sum.outputTokens += c.outputTokens;
    sum.cachedInputTokens += c.cacheReadTokens;
  }
  if (ref.provider === "fake") return { ...sum, costUsd: 0 };
  // Each request is priced on its own; one unpriced request makes the total unknown.
  let total = 0;
  for (const c of calls) {
    const one = costUsd(ref.model, c);
    if (one === undefined) return sum;
    total += one;
  }
  return { ...sum, costUsd: Math.round(total * 1e8) / 1e8 };
}
