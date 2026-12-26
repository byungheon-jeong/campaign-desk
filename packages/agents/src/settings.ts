import type { Settings } from "@desk/contracts";

/** The referee sees the truth and sets the odds, so it gets the stronger model. */
export const DEFAULT_SETTINGS: Settings = {
  roles: {
    referee: { provider: "anthropic", model: "claude-opus-5-6" },
    interpreter: { provider: "anthropic", model: "claude-sonnet-5-6" },
    narrator: { provider: "anthropic", model: "claude-sonnet-5-6" },
    ask: { provider: "anthropic", model: "claude-sonnet-5-6" },
    reveal: { provider: "anthropic", model: "claude-sonnet-5-6" },
  },
  budget: { perTurnUsd: 1, perMonthUsd: 60 },
};
