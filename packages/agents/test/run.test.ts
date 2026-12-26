import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { ReadBack, Situation, type GameMasterConfig, type ModelRef, type Settings } from "@desk/contracts";
import { AgentError } from "../src/errors.js";
import { createGameMasterWith, testConnectionWith } from "../src/game-master.js";
import { extractJson, parseReply, wireSchema } from "../src/json.js";
import { costUsd, usageFor } from "../src/pricing.js";
import { BACKOFF_MS } from "../src/run.js";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import { digest, goodReadBack, makeWorld, HIDDEN_A, order, situation, view } from "./fixtures.js";

const usage = (input = 1000, output = 200, cacheRead?: number) => ({
  inputTokens: { total: input, noCache: input - (cacheRead ?? 0), cacheRead, cacheWrite: undefined },
  outputTokens: { total: output, text: output, reasoning: undefined },
});
const reply = (text: string, u = usage()) => ({ content: [{ type: "text" as const, text }], finishReason: { unified: "stop" as const, raw: undefined }, usage: u, warnings: [] });

const HANG = Symbol("never answers");
type Step = string | Error | typeof HANG;
const streamOf = (text: string, u = usage()) =>
  simulateReadableStream({
    chunks: [
      { type: "text-start" as const, id: "t" },
      ...(text.match(/[\s\S]{1,40}/g) ?? []).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
      { type: "text-end" as const, id: "t" },
      { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, logprobs: undefined, usage: u },
    ],
  });
/** A model that answers with each step in turn (the last one repeats), whether asked plainly or as a stream. */
function scripted(steps: Step[]) {
  let i = 0;
  const next = () => steps[Math.min(i++, steps.length - 1)]!;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      const step = next();
      if (step === HANG) return new Promise<never>(() => {});
      if (step instanceof Error) throw step;
      return reply(step);
    },
    doStream: async () => {
      const step = next();
      if (step === HANG) return { stream: new ReadableStream<never>({ start() {} }) };
      if (step instanceof Error) throw step;
      return { stream: streamOf(step) };
    },
  });
  return model;
}

const settings = (provider: ModelRef["provider"], model = "claude-sonnet-5-6"): Settings => ({
  ...DEFAULT_SETTINGS,
  roles: { interpreter: { provider, model }, referee: { provider, model }, narrator: { provider, model }, ask: { provider, model }, reveal: { provider, model } },
});

function harness(model: MockLanguageModelV4, provider: ModelRef["provider"] = "anthropic", modelId?: string, timeoutMs?: number) {
  const sleeps: number[] = [];
  const config: GameMasterConfig = { settings: settings(provider, modelId), getKey: () => undefined };
  const gm = createGameMasterWith(config, { resolve: () => ({ model, providerOptions: {} }), sleep: async (ms) => void sleeps.push(ms), now: () => 0, ...(timeoutMs !== undefined ? { timeoutMs } : {}) });
  return { gm, sleeps, config };
}

const promptText = (call: { prompt: unknown }) => JSON.stringify(call.prompt);
const apiError = (statusCode: number, body: string, isRetryable: boolean) =>
  new APICallError({ message: "request failed", url: "https://example.test/v1", requestBodyValues: {}, statusCode, responseBody: body, isRetryable });

describe("validation", () => {
  it("returns a value that passes the contract schema, with usage and cost", async () => {
    const model = scripted([JSON.stringify(goodReadBack)]);
    const { gm } = harness(model);
    const r = await gm.interpret({ view, situation, orderText: "B first, then E" });
    expect(ReadBack.parse(r.value)).toEqual(r.value);
    expect(r.model).toEqual({ provider: "anthropic", model: "claude-sonnet-5-6" });
    expect(r.usage).toEqual({ inputTokens: 1000, outputTokens: 200, cachedInputTokens: 0, costUsd: 0.004 });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it("asks the provider to enforce the schema, and marks the stable prefix for caching", async () => {
    const model = scripted([JSON.stringify(goodReadBack)]);
    await harness(model).gm.interpret({ view, situation, orderText: "A and C" });
    const call = model.doGenerateCalls[0]!;
    expect(call.responseFormat?.type).toBe("json");
    expect(JSON.stringify(call.responseFormat)).toContain("characterLocation");
    const [system, user] = call.prompt;
    expect(system!.role).toBe("system");
    expect(system!.providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
    expect(JSON.stringify(user)).toContain("A and C");
    // Nothing the current Claude models reject: no sampling settings, no tools, no forced tool choice.
    expect(call.temperature).toBeUndefined();
    expect(call.topP).toBeUndefined();
    expect(call.tools ?? []).toHaveLength(0);
    expect(["auto", undefined]).toContain(call.toolChoice?.type);
  });

  it("retries once with the validation errors attached", async () => {
    const bad = JSON.stringify({ restated: "Take the patrol.", tasks: "none", assumptions: [] });
    const model = scripted([bad, JSON.stringify(goodReadBack)]);
    const { gm } = harness(model);
    const r = await gm.interpret({ view, situation, orderText: "B" });
    expect(r.value.restated).toBe("Take the patrol, then cross.");
    expect(model.doGenerateCalls).toHaveLength(2);
    expect(promptText(model.doGenerateCalls[0]!)).not.toContain("could not be used");
    const second = promptText(model.doGenerateCalls[1]!);
    expect(second).toContain("could not be used");
    expect(second).toContain("tasks: ");
    expect(second).toContain("characterLocation: ");
    expect(second).toContain("Take the patrol."); // the rejected reply is shown back
    // Both requests are paid for.
    expect(r.usage.inputTokens).toBe(2000);
    expect(r.usage.costUsd).toBe(0.008);
  });

  it("gives up after the single retry with a typed, retryable error", async () => {
    const model = scripted(["not json at all"]);
    const { gm } = harness(model);
    const err = await gm.ask({ view, situation, question: "Where is Reynier?", history: [] }).catch((e) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect(err).toMatchObject({ stage: "ask", retryable: true });
    expect(err.message).toContain("not a JSON object");
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it("treats a cut-off reply as invalid and says so on the retry", async () => {
    let n = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => (n++ === 0 ? { ...reply('{"answer":"Half an ans'), finishReason: { unified: "length" as const, raw: "max_tokens" } } : reply('{"answer":"Whole."}')),
    });
    const r = await harness(model).gm.reveal({ world: makeWorld(HIDDEN_A), situation, question: "What does Reynier intend?" });
    expect(r.value.answer).toBe("Whole.");
    expect(promptText(model.doGenerateCalls[1]!)).toContain("cut off");
  });
});

describe("fallback JSON extraction", () => {
  it("finds the object in a fence, in prose, and past braces inside strings", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you are:\n{"a":"} not the end {","b":[1,2]}\nHope that helps.')).toEqual({ a: "} not the end {", b: [1, 2] });
    expect(extractJson("Sorry, {not json} but then {\"ok\":true}")).toEqual({ ok: true });
    expect(extractJson("no object here")).toBeUndefined();
  });

  it("drops nulls that stand for absent optional keys", () => {
    const parsed = parseReply(ReadBack, JSON.stringify({ ...goodReadBack, question: null, warning: null }));
    expect(parsed).toEqual({ ok: true, value: goodReadBack });
  });

  it("the referee is asked in words and its fenced, chatty reply still parses", async () => {
    const plan = { reasoning: "r", elapsedMinutes: 60, always: [], checks: [{ id: "c1", name: "The patrol is taken", visibility: "open", base: 55, factors: [{ label: "Surprise", mod: 10 }], onPass: [{ type: "apply_loss", unitId: "brigade", arm: "horse", men: 3, cause: "skirmish" }], onFail: [], onlyIf: null }], stopsBecause: "Dusk." };
    const model = scripted([`Here is my plan.\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\nGood luck!`]);
    const r = await harness(model).gm.referee({ world: makeWorld(HIDDEN_A), situation, order, recent: [] });
    expect(r.value.checks[0]!.onPass[0]).toMatchObject({ type: "apply_loss", men: 3, guns: 0 });
    expect(r.value.fixFacts).toEqual([]);
    // The referee's reply is long and slow, so it is always asked for as a stream.
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(model.doStreamCalls).toHaveLength(1);
    const call = model.doStreamCalls[0]!;
    expect(call.responseFormat?.type ?? "text").toBe("text");
    expect(promptText(call)).toContain("Reply with one JSON object and nothing else");
  });

  it("falls back to asking in words when an endpoint rejects the schema, and remembers", async () => {
    const model = scripted([apiError(400, '{"error":{"message":"response_format json_schema is not supported"}}', false), "Sure!\n" + JSON.stringify(goodReadBack), JSON.stringify(goodReadBack)]);
    const { gm, sleeps } = harness(model, "custom", "local-model");
    const r = await gm.interpret({ view, situation, orderText: "B" });
    expect(r.value).toEqual(goodReadBack);
    expect(r.usage.costUsd).toBeUndefined(); // unknown model: no price
    expect(sleeps).toEqual([]);
    expect(model.doGenerateCalls[0]!.responseFormat?.type).toBe("json");
    expect(model.doGenerateCalls[1]!.responseFormat?.type ?? "text").toBe("text");
    expect(promptText(model.doGenerateCalls[1]!)).toContain("It must match this JSON Schema");
    await gm.interpret({ view, situation, orderText: "E" });
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(model.doGenerateCalls[2]!.responseFormat?.type ?? "text").toBe("text");
  });

  it("the schema sent to providers keeps to plain JSON Schema", () => {
    const text = JSON.stringify(wireSchema(Situation));
    for (const banned of ["minItems", "maxItems", "$schema", '"default"', "minimum", "pattern"]) expect(text).not.toContain(banned);
    expect(text).toContain('"additionalProperties":false');
  });
});

describe("transport errors", () => {
  it("retries twice with backoff, then succeeds", async () => {
    const model = scripted([new TypeError("fetch failed"), apiError(529, '{"error":{"message":"Overloaded"}}', true), JSON.stringify(goodReadBack)]);
    const { gm, sleeps } = harness(model);
    const r = await gm.interpret({ view, situation, orderText: "B" });
    expect(r.value).toEqual(goodReadBack);
    expect(sleeps).toEqual(BACKOFF_MS);
    expect(model.doGenerateCalls).toHaveLength(3);
  });

  it("throws a typed retryable error after the third failure, carrying the provider's words", async () => {
    const model = scripted([apiError(529, '{"error":{"message":"Overloaded"}}', true)]);
    const { gm, sleeps } = harness(model);
    const err = await gm.interpret({ view, situation, orderText: "B" }).catch((e) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect(err.toJSON()).toEqual({ stage: "interpreter", retryable: true, message: "The provider had a fault (HTTP 529): Overloaded" });
    expect(sleeps).toHaveLength(2);
    expect(model.doGenerateCalls).toHaveLength(3);
  });

  it("does not retry a refused key", async () => {
    const model = scripted([apiError(401, '{"error":{"message":"invalid x-api-key"}}', false)]);
    const { gm, sleeps } = harness(model);
    const err = await gm.interpret({ view, situation, orderText: "B" }).catch((e) => e);
    expect(err).toMatchObject({ stage: "interpreter", retryable: false });
    expect(err.message).toContain("invalid x-api-key");
    expect(sleeps).toEqual([]);
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it("reports a missing key without calling anything", async () => {
    const { createGameMaster } = await import("../src/index.js");
    const gm = createGameMaster({ settings: DEFAULT_SETTINGS, getKey: () => undefined });
    const err = await gm.ask({ view, situation, question: "?", history: [] }).catch((e) => e);
    expect(err).toMatchObject({ stage: "ask", retryable: false });
    expect(err.message).toContain("No Anthropic API key");
  });
});

describe("slow replies", () => {
  const plan = { reasoning: "r", elapsedMinutes: 60, always: [], checks: [], stopsBecause: "Dusk." };
  const refereeInput = () => ({ world: makeWorld(HIDDEN_A), situation, order, recent: [] });

  it("gives a request one overall time limit, re-sends it once only, and then fails as retryable", async () => {
    const model = scripted([HANG]);
    const { gm, sleeps } = harness(model, "anthropic", undefined, 30);
    const err = await gm.referee(refereeInput()).catch((e) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect(err).toMatchObject({ stage: "referee", retryable: true });
    expect(err.message).toMatch(/did not finish its answer within 1 second, 2 times running/);
    // Two requests in all, not three, and no pause between them.
    expect(model.doStreamCalls).toHaveLength(2);
    expect(sleeps).toEqual([]);
    // Each request was told to stop when its time ran out.
    expect(model.doStreamCalls.every((c) => c.abortSignal?.aborted === true)).toBe(true);
  });

  it("uses the second attempt when it answers in time", async () => {
    const model = scripted([HANG, JSON.stringify(plan)]);
    const r = await harness(model, "anthropic", undefined, 30).gm.referee(refereeInput());
    expect(r.value.stopsBecause).toBe("Dusk.");
    expect(model.doStreamCalls).toHaveLength(2);
  });

  it("limits a reply that starts and then stalls part of the way through", async () => {
    let n = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        n++;
        return { stream: new ReadableStream({ start(c) { c.enqueue({ type: "text-start", id: "t" }); c.enqueue({ type: "text-delta", id: "t", delta: '{"reasoning":"half' }); } }) };
      },
    });
    const err = await harness(model, "anthropic", undefined, 30).gm.referee(refereeInput()).catch((e) => e);
    expect(err).toMatchObject({ stage: "referee", retryable: true });
    expect(n).toBe(2);
  });

  it("applies the same limit to calls that are not streamed", async () => {
    const model = scripted([HANG]);
    const err = await harness(model, "anthropic", undefined, 30).gm.interpret({ view, situation, orderText: "B" }).catch((e) => e);
    expect(err).toMatchObject({ stage: "interpreter", retryable: true });
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it("counts time-outs across the correction round too", async () => {
    // A bad reply, then silence on the corrected request, then silence again: three requests, never four.
    const model = scripted(["not json", HANG, HANG, JSON.stringify(plan)]);
    const err = await harness(model, "anthropic", undefined, 30).gm.referee(refereeInput()).catch((e) => e);
    expect(err).toMatchObject({ retryable: true });
    expect(model.doStreamCalls).toHaveLength(3);
  });

  it("still retries a streamed request that fails in transit, with backoff", async () => {
    const model = scripted([new TypeError("fetch failed"), JSON.stringify(plan)]);
    const { gm, sleeps } = harness(model);
    const r = await gm.referee(refereeInput());
    expect(r.value.elapsedMinutes).toBe(60);
    expect(sleeps).toEqual([BACKOFF_MS[0]]);
    expect(model.doStreamCalls).toHaveLength(2);
  });

  it("allows four minutes by default", async () => {
    const { CALL_TIMEOUT_MS, TIMEOUT_RETRIES } = await import("../src/run.js");
    expect(CALL_TIMEOUT_MS).toBe(240_000);
    expect(TIMEOUT_RETRIES).toBe(1);
  });
});

describe("cost", () => {
  const M = 1_000_000;
  it("prices input, output, cache reads and cache writes per million tokens", () => {
    expect(costUsd("claude-opus-5-6", { inputTokens: M, outputTokens: M, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(24);
    expect(costUsd("claude-sonnet-5-6", { inputTokens: M, outputTokens: M, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(12);
    // 10,000 plain + 40,000 read from cache + 15,000 out on Opus 5.6: 0.04 + 0.008 + 0.30
    expect(costUsd("claude-opus-5-6", { inputTokens: 50_000, outputTokens: 15_000, cacheReadTokens: 40_000, cacheWriteTokens: 0 })).toBe(0.348);
    // cache writes cost 1.25 times input
    expect(costUsd("claude-sonnet-5-6", { inputTokens: 10_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 10_000 })).toBe(0.025);
  });
  it("prices Haiku 5.5 by prompt length", () => {
    expect(costUsd("claude-haiku-5-5", { inputTokens: 100_000, outputTokens: 10_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(0.015);
    expect(costUsd("claude-haiku-5-5", { inputTokens: 200_000, outputTokens: 10_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(0.125);
  });
  it("knows OpenRouter's spelling, and leaves unknown models unpriced", () => {
    expect(costUsd("anthropic/claude-sonnet-5.6", { inputTokens: M, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(2);
    expect(costUsd("some/other-model", { inputTokens: M, outputTokens: M, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeUndefined();
    const u = usageFor({ provider: "custom", model: "llama" }, [{ inputTokens: 5, outputTokens: 7, cacheReadTokens: 2, cacheWriteTokens: 0 }]);
    expect(u).toEqual({ inputTokens: 5, outputTokens: 7, cachedInputTokens: 2 });
    expect("costUsd" in u).toBe(false);
  });
  it("reports cached tokens from the provider's usage", async () => {
    const model = new MockLanguageModelV4({ doGenerate: async () => reply(JSON.stringify(goodReadBack), usage(10_000, 500, 8_000)) });
    const r = await harness(model, "anthropic", "claude-opus-5-6").gm.interpret({ view, situation, orderText: "B" });
    // 2,000 plain at 4 + 8,000 cached at 0.20 + 500 out at 20, per million
    expect(r.usage).toEqual({ inputTokens: 10_000, outputTokens: 500, cachedInputTokens: 8_000, costUsd: 0.0196 });
  });
});

describe("narrator streaming", () => {
  const next = { ...situation, headline: "The patrol is taken.", scene: "The dragoons throw down their carbines.\n\n> **Taylor:** \"Seventy-eight, sir.\"" };
  const finish = { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, logprobs: undefined, usage: usage(3000, 900) };

  it("passes the growing scene to onSceneDelta and returns the validated situation", async () => {
    const text = JSON.stringify(next);
    const pieces = text.match(/[\s\S]{1,17}/g)!;
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({ chunks: [{ type: "text-start" as const, id: "t" }, ...pieces.map((delta) => ({ type: "text-delta" as const, id: "t", delta })), { type: "text-end" as const, id: "t" }, finish] }),
      }),
    });
    const seen: string[] = [];
    const r = await harness(model).gm.narrate({ view, previous: situation, order, digest }, (t) => seen.push(t));
    expect(r.value).toEqual(Situation.parse(next));
    expect(r.usage.outputTokens).toBe(900);
    expect(seen.length).toBeGreaterThan(3);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.startsWith(seen[i - 1]!)).toBe(true);
    expect(seen.at(-1)).toBe(next.scene);
    expect(seen.join("")).not.toContain("headline");
  });

  it("streams even when no listener is given, because the scene is a long reply", async () => {
    const model = scripted([JSON.stringify(next)]);
    const r = await harness(model).gm.narrate({ view, previous: situation, order, digest });
    expect(r.value.headline).toBe("The patrol is taken.");
    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("surfaces a failure in mid-stream as a typed error", async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({ stream: simulateReadableStream({ chunks: [{ type: "text-start" as const, id: "t" }, { type: "text-delta" as const, id: "t", delta: '{"headline":"x' }, { type: "error" as const, error: apiError(401, '{"error":{"message":"key revoked"}}', false) }] }) }),
    });
    const err = await harness(model).gm.narrate({ view, previous: situation, order, digest }, () => {}).catch((e) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect(err).toMatchObject({ stage: "narrator", retryable: false });
    expect(err.message).toContain("key revoked");
  });
});

describe("testConnection", () => {
  const config: GameMasterConfig = { settings: DEFAULT_SETTINGS, getKey: () => undefined };
  const ref: ModelRef = { provider: "openrouter", model: "anthropic/claude-sonnet-5.6" };
  it("reports success plainly", async () => {
    const r = await testConnectionWith(ref, config, { resolve: () => ({ model: scripted(["ready"]), providerOptions: {} }), now: () => 5 });
    expect(r).toEqual({ ok: true, detail: 'OpenRouter answered with anthropic/claude-sonnet-5.6 in 0 ms: "ready".' });
  });
  it("includes the provider's error text on failure", async () => {
    const r = await testConnectionWith(ref, config, { resolve: () => ({ model: scripted([apiError(402, '{"error":{"message":"Insufficient credits"}}', false)]), providerOptions: {} }) });
    expect(r.ok).toBe(false);
    expect(r.detail).toContain("Insufficient credits");
  });
  it("reports a missing key or address, and needs nothing for the placeholder", async () => {
    const { testConnection } = await import("../src/index.js");
    expect(await testConnection(ref, config)).toEqual({ ok: false, detail: "No OpenRouter API key is saved. Add one in Settings." });
    expect((await testConnection({ provider: "custom", model: "x" }, config)).detail).toContain("base URL");
    expect((await testConnection({ provider: "fake", model: "x" }, config)).ok).toBe(true);
  });
});
