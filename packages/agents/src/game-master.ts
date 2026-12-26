import { generateText, parsePartialJson } from "ai";
import type { GameMaster, GameMasterConfig, ModelRef, RoleName } from "@desk/contracts";
import { AgentError } from "./errors.js";
import { createFakeGameMaster } from "./fake.js";
import { buildSummariseCall, summariseSchema } from "./memory/summarise.js";
import { resolveModel, type ResolvedModel } from "./models.js";
import { askSchema, buildAskCall } from "./player/ask.js";
import { buildInterpretCall, interpretSchema } from "./player/interpret.js";
import { buildNarrateCall, narrateSchema, sceneSoFar } from "./player/narrate.js";
import { runResearch, type ResearchDeps } from "./research/research.js";
import { createPinnedFetch } from "./research/pinned-fetch.js";
import type { FetchLike, LookupLike, PinnedFetchLike, ToolName } from "./research/tools.js";
import { describeFailure, runRole, type RunDeps } from "./run.js";
import { buildRefereeCall, refereeSchema } from "./truth/referee.js";
import { buildRevealCall, revealSchema } from "./truth/reveal.js";

/** Seams for tests: swap the model layer and the clock. Not part of the public interface. */
export type Internals = {
  resolve?: (ref: ModelRef, role: RoleName | "connection") => ResolvedModel;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** The overall time limit for one request, in milliseconds. */
  timeoutMs?: number;
  /** How the researcher's tools reach the web. Defaults to the global fetch. */
  fetch?: FetchLike;
  /** How host names are resolved before a page is opened. Defaults to the system resolver; null switches the check off. */
  lookup?: LookupLike | null;
  /**
   * How a page is fetched from the one address that was resolved and checked. Defaults to a direct
   * https connection to that address when the app uses its own fetch and resolver; null switches it off.
   */
  fetchPinned?: PinnedFetchLike | null;
  /** Time limits for single research tools, in milliseconds. */
  toolTimeouts?: Partial<Record<ToolName, number>>;
};

/** Which role's model a role borrows when none is chosen for it. */
const FALLBACK: Partial<Record<RoleName, RoleName>> = { researcher: "ask", chronicler: "narrator" };

const systemLookup: LookupLike = async (host) => {
  const { lookup } = await import("node:dns/promises");
  return (await lookup(host, { all: true })).map((a) => a.address);
};

/** True when Node has been told to send the built-in fetch through a proxy named in the environment. */
function behindProxy(): boolean {
  const env = process.env;
  return Boolean(env.NODE_USE_ENV_PROXY) && Boolean(env.HTTPS_PROXY || env.https_proxy);
}

export function createGameMasterWith(config: GameMasterConfig, internals: Internals = {}): GameMaster {
  const fake = createFakeGameMaster();
  const deps: RunDeps = {
    resolve: internals.resolve ?? ((ref, role) => resolveModel(ref, config, role)),
    sleep: internals.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    now: internals.now ?? Date.now,
    jsonOnly: new Set(),
    ...(internals.timeoutMs !== undefined ? { timeoutMs: internals.timeoutMs } : {}),
  };

  const lookup = internals.lookup === null ? undefined : (internals.lookup ?? (internals.fetch ? undefined : systemLookup));
  // The request goes to the address that was checked, unless the app's fetch is told to use a proxy:
  // a proxy resolves names itself, and a direct connection past it would fail or be wrong.
  const fetchPinned = internals.fetchPinned === null || !lookup ? undefined : (internals.fetchPinned ?? (internals.fetch || behindProxy() ? undefined : createPinnedFetch()));
  const researchDeps: ResearchDeps = {
    resolve: (ref) => deps.resolve(ref, "researcher"),
    sleep: deps.sleep,
    now: deps.now,
    fetch: internals.fetch ?? ((url, init) => fetch(url, init)),
    ...(lookup ? { lookup } : {}),
    ...(fetchPinned ? { fetchPinned } : {}),
    ...(internals.toolTimeouts ? { toolTimeouts: internals.toolTimeouts } : {}),
    noWebSearch: new Set(),
    ...(internals.timeoutMs !== undefined ? { timeoutMs: internals.timeoutMs } : {}),
  };

  function refFor(role: RoleName): ModelRef {
    const fallback = FALLBACK[role];
    const ref = config.settings.roles[role] ?? (fallback ? config.settings.roles[fallback] : undefined);
    if (!ref) throw new AgentError({ stage: role, message: `No model is chosen for the ${role}. Pick one in Settings.`, retryable: false });
    return ref;
  }

  return {
    async interpret(input) {
      const ref = refFor("interpreter");
      if (ref.provider === "fake") return fake.interpret(input);
      return runRole({ role: "interpreter", ref, schema: interpretSchema, structured: "schema", ...buildInterpretCall(input) }, deps);
    },

    async referee(input) {
      const ref = refFor("referee");
      if (ref.provider === "fake") return fake.referee(input);
      // Asked for in words on every provider. The plan's schema (fifteen kinds of effect, many
      // optional fields) is more than providers' schema enforcement accepts, and on Claude the
      // SDK's substitute is a forced tool call, which the current models reject.
      // Streamed: at high effort the plan can take minutes, and an unstreamed request that long
      // dies waiting for the first byte and would then be sent again in full.
      return runRole({ role: "referee", ref, schema: refereeSchema, structured: "json", stream: true, ...buildRefereeCall(input) }, deps);
    },

    async narrate(input, onSceneDelta) {
      const ref = refFor("narrator");
      if (ref.provider === "fake") return fake.narrate(input, onSceneDelta);
      let sent = "";
      const onText = onSceneDelta
        ? async (soFar: string) => {
            const start = soFar.indexOf("{");
            if (start === -1 || !soFar.includes('"scene"')) return;
            const { value } = await parsePartialJson(soFar.slice(start));
            const scene = sceneSoFar(value);
            if (scene && scene !== sent) {
              sent = scene;
              onSceneDelta(scene);
            }
          }
        : undefined;
      // Streamed whether or not anyone is listening: the scene is the other long reply.
      return runRole({ role: "narrator", ref, schema: narrateSchema, structured: "schema", stream: true, onText, ...buildNarrateCall(input) }, deps);
    },

    async ask(input) {
      const ref = refFor("ask");
      if (ref.provider === "fake") return fake.ask(input);
      return runRole({ role: "ask", ref, schema: askSchema, structured: "schema", ...buildAskCall(input) }, deps);
    },

    async reveal(input) {
      const ref = refFor("reveal");
      if (ref.provider === "fake") return fake.reveal(input);
      return runRole({ role: "reveal", ref, schema: revealSchema, structured: "schema", ...buildRevealCall(input) }, deps);
    },

    async research(input) {
      const ref = refFor("researcher");
      if (ref.provider === "fake") return fake.research(input);
      return runResearch(input, ref, researchDeps);
    },

    async summarise(input) {
      const ref = refFor("chronicler");
      if (ref.provider === "fake") return fake.summarise(input);
      if (!input.entries.length) throw new AgentError({ stage: "chronicler", message: "There are no entries to fold into a chapter.", retryable: false });
      const mixed = input.entries.find((e) => e.audience !== input.audience);
      if (mixed) {
        throw new AgentError({ stage: "chronicler", retryable: false, message: `The chronicler was handed an entry for the "${mixed.audience}" audience (${mixed.id}) in a batch for "${input.audience}". A chapter holds one audience only, so nothing was sent to the model.` });
      }
      return runRole({ role: "chronicler", ref, schema: summariseSchema, structured: "schema", ...buildSummariseCall(input) }, deps);
    },
  };
}

export function createGameMaster(config: GameMasterConfig): GameMaster {
  return createGameMasterWith(config);
}

const PROVIDER_NAME: Record<ModelRef["provider"], string> = { anthropic: "Anthropic", openrouter: "OpenRouter", custom: "The custom endpoint", fake: "The placeholder game master" };

export async function testConnectionWith(ref: ModelRef, config: GameMasterConfig, internals: Internals = {}): Promise<{ ok: boolean; detail: string }> {
  if (ref.provider === "fake") return { ok: true, detail: "The placeholder game master needs no connection. It writes placeholder text only." };
  const now = internals.now ?? Date.now;
  const started = now();
  try {
    const resolved = (internals.resolve ?? ((r, role) => resolveModel(r, config, role)))(ref, "connection");
    const { text } = await generateText({
      model: resolved.model,
      prompt: "This is a connection test. Reply with the single word: ready",
      maxRetries: 0,
      providerOptions: resolved.providerOptions,
      ...(resolved.maxOutputTokens ? { maxOutputTokens: resolved.maxOutputTokens } : {}),
    });
    const said = text.trim().replace(/\s+/g, " ").slice(0, 60);
    return { ok: true, detail: `${PROVIDER_NAME[ref.provider]} answered with ${ref.model} in ${now() - started} ms${said ? `: "${said}"` : " (an empty reply)"}.` };
  } catch (e) {
    return { ok: false, detail: describeFailure(e).message };
  }
}

export function testConnection(ref: ModelRef, config: GameMasterConfig): Promise<{ ok: boolean; detail: string }> {
  return testConnectionWith(ref, config);
}
