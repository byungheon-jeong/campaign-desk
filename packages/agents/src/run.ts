import { APICallError, NoObjectGeneratedError, Output, generateText, jsonSchema, streamText, type ModelMessage } from "ai";
import type { z } from "zod";
import type { AgentResult, ModelRef, RoleName } from "@desk/contracts";
import { AgentError } from "./errors.js";
import { parseReply, wireSchema } from "./json.js";
import { SetupError, type ResolvedModel } from "./models.js";
import { usageFor, type TokenCounts } from "./pricing.js";

/** One role's request, already turned into text. */
export type RoleCall<T> = {
  role: RoleName;
  ref: ModelRef;
  schema: z.ZodType<T>;
  /** The role's standing instructions. Identical on every call, so it is the cached prefix. */
  system: string;
  /** The state of play for this turn. Stable while the player asks several questions. */
  context: string;
  /** What changes on every call: the order, the question. */
  task: string;
  /** Plain description of the JSON wanted, used when the provider cannot enforce a schema. */
  shape: string;
  /** "schema": ask the provider to enforce the schema. "json": ask in words and check afterwards. */
  structured: "schema" | "json";
  /** When given, the reply is streamed and this receives the whole text so far after each piece. */
  onText?: (soFar: string) => void | Promise<void>;
};

export type RunDeps = {
  resolve: (ref: ModelRef, role: RoleName) => ResolvedModel;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** Models found not to accept a schema; asked in words from then on. */
  jsonOnly: Set<string>;
};

/** Waits before the second and third attempt at a request that failed in transit. */
export const BACKOFF_MS = [800, 2500];
const CACHE = { anthropic: { cacheControl: { type: "ephemeral" } } };
const JSON_ONLY_RULE =
  "Reply with one JSON object and nothing else: no introduction, no explanation, no code fence. Leave out optional keys you have no value for.";

type Reply = { text: string; tokens: TokenCounts; cutOff: boolean };

class Transient extends Error {}

export async function runRole<T>(call: RoleCall<T>, deps: RunDeps): Promise<AgentResult<T>> {
  const started = deps.now();
  const calls: TokenCounts[] = [];
  let resolved: ResolvedModel;
  try {
    resolved = deps.resolve(call.ref, call.role);
  } catch (e) {
    throw new AgentError({ stage: call.role, message: e instanceof Error ? e.message : String(e), retryable: false, cause: e });
  }

  const key = `${call.ref.provider}:${call.ref.model}`;
  let correction: string | undefined;
  let lastErrors: string[] = [];

  // First attempt, then one more with the validation errors attached.
  for (let round = 0; round < 2; round++) {
    const reply = await requestWithRetries(call, resolved, deps, key, correction);
    calls.push(reply.tokens);
    const parsed: ReturnType<typeof parseReply<T>> = reply.cutOff
      ? { ok: false, errors: ["The reply ran out of room and was cut off before the JSON was complete. Write a shorter reply."] }
      : parseReply(call.schema, reply.text);
    if (parsed.ok) {
      return { value: parsed.value, usage: usageFor(call.ref, calls), model: call.ref, ms: deps.now() - started };
    }
    lastErrors = parsed.errors;
    correction = correctionNote(reply.text, parsed.errors);
  }

  throw new AgentError({
    stage: call.role,
    message: `The model's reply did not fit the form the game needs, twice running. ${lastErrors.slice(0, 3).join("; ")}`,
    retryable: true,
  });
}

export function correctionNote(previous: string, errors: string[]): string {
  const shown = previous.trim() ? `Your previous reply was:\n<previous_reply>\n${previous.trim()}\n</previous_reply>\n\n` : "";
  return `${shown}That reply could not be used. Problems found:\n${errors.map((e) => `- ${e}`).join("\n")}\n\nSend the whole reply again as one corrected JSON object.`;
}

/** The exact text a model would be sent. Exposed so tests can compare prompts. */
export function buildMessages(call: Pick<RoleCall<unknown>, "system" | "context" | "task" | "shape">, mode: "schema" | "json", correction?: string) {
  const system = mode === "json" ? `${call.system}\n\n# Reply format\n${JSON_ONLY_RULE}\n${call.shape}` : call.system;
  const parts = [
    { type: "text" as const, text: call.context, providerOptions: CACHE },
    { type: "text" as const, text: call.task },
  ];
  if (correction) parts.push({ type: "text" as const, text: correction });
  const messages: ModelMessage[] = [{ role: "user", content: parts }];
  return { instructions: { role: "system" as const, content: system, providerOptions: CACHE }, messages };
}

async function requestWithRetries<T>(call: RoleCall<T>, resolved: ResolvedModel, deps: RunDeps, key: string, correction: string | undefined): Promise<Reply> {
  let failures = 0;
  for (;;) {
    const mode = call.structured === "schema" && !deps.jsonOnly.has(key) ? "schema" : "json";
    try {
      return await requestOnce(call, resolved, mode, correction);
    } catch (e) {
      if (e instanceof AgentError) throw e;
      if (mode === "schema" && rejectsSchema(e)) {
        // The endpoint would not take a schema. Ask in words instead, from now on.
        deps.jsonOnly.add(key);
        continue;
      }
      const { retryable, message } = describeFailure(e);
      if (!retryable || failures >= BACKOFF_MS.length) {
        throw new AgentError({ stage: call.role, message, retryable, cause: e });
      }
      await deps.sleep(BACKOFF_MS[failures]!);
      failures++;
    }
  }
}

async function requestOnce<T>(call: RoleCall<T>, resolved: ResolvedModel, mode: "schema" | "json", correction: string | undefined): Promise<Reply> {
  const { instructions, messages } = buildMessages(call, mode, correction);
  const common = {
    model: resolved.model,
    instructions,
    messages,
    ...(resolved.maxOutputTokens ? { maxOutputTokens: resolved.maxOutputTokens } : {}),
    // Retries are handled here so that they can be counted, reported and tested.
    maxRetries: 0,
    providerOptions: resolved.providerOptions,
    // The schema is sent for the provider to enforce; checking the result is done by zod in runRole.
    ...(mode === "schema" ? { output: Output.object({ schema: jsonSchema(wireSchema(call.schema)) }) } : {}),
  };

  let text: string;
  let usage: Awaited<ReturnType<typeof generateText>>["usage"];
  let finishReason: string;
  let rawFinishReason: string | undefined;

  if (call.onText) {
    let streamError: unknown;
    const result = streamText({ ...common, onError: ({ error }) => void (streamError = error) });
    text = "";
    for await (const piece of result.textStream) {
      text += piece;
      await call.onText(text);
    }
    if (streamError !== undefined) throw streamError;
    [usage, finishReason, rawFinishReason] = await Promise.all([result.usage, result.finishReason, result.rawFinishReason]);
  } else {
    try {
      const result = await generateText(common);
      ({ text, usage, finishReason, rawFinishReason } = result);
    } catch (e) {
      // The SDK could not read the reply as JSON. Hand the text on; parseReply is more forgiving.
      if (!NoObjectGeneratedError.isInstance(e) || e.text === undefined || !e.usage) throw e;
      ({ text, usage } = e);
      finishReason = e.finishReason ?? "stop";
    }
  }

  if (finishReason === "content-filter") {
    throw new AgentError({ stage: call.role, message: "The model declined to answer (the provider's safety filter stopped the reply).", retryable: false });
  }
  if (finishReason === "error") {
    // On Claude this is "schema_enforcement_failed": the reply is to be thrown away and asked for again.
    throw new Transient(`The model stopped without a usable reply${rawFinishReason ? ` (${rawFinishReason})` : ""}.`);
  }

  const cacheRead = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const cacheWrite = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  const tokens: TokenCounts = {
    inputTokens: usage.inputTokens ?? (usage.inputTokenDetails?.noCacheTokens ?? 0) + cacheRead + cacheWrite,
    outputTokens: usage.outputTokens ?? 0,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  };
  return { text, tokens, cutOff: finishReason === "length" };
}

/** A 4xx that points at the request's shape rather than at the key, the quota or the model name. */
function rejectsSchema(e: unknown): boolean {
  return APICallError.isInstance(e) && [400, 415, 422, 501].includes(e.statusCode ?? 0);
}

export function describeFailure(e: unknown): { retryable: boolean; message: string } {
  if (e instanceof SetupError) return { retryable: false, message: e.message };
  if (e instanceof Transient) return { retryable: true, message: e.message };
  if (APICallError.isInstance(e)) {
    const status = e.statusCode;
    const detail = providerText(e);
    const lead =
      status === 401 || status === 403 ? "The provider refused the API key"
      : status === 404 ? "The provider does not know that model or address"
      : status === 429 ? "The provider is rate-limiting or out of credit"
      : status !== undefined && status >= 500 ? "The provider had a fault"
      : "The provider rejected the request";
    return { retryable: e.isRetryable, message: `${lead}${status ? ` (HTTP ${status})` : ""}: ${detail}` };
  }
  if (e instanceof Error && e.name === "AbortError") return { retryable: false, message: "The request was cancelled." };
  // Anything else at this point is the network: refused, reset, timed out, bad address.
  const cause = e instanceof Error && e.cause instanceof Error ? ` (${e.cause.message})` : "";
  return { retryable: true, message: `Could not reach the model: ${e instanceof Error ? e.message : String(e)}${cause}` };
}

function providerText(e: APICallError): string {
  const body = e.responseBody?.trim();
  if (body) {
    try {
      const j = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
      const m = typeof j.error === "string" ? j.error : (j.error?.message ?? j.message);
      if (typeof m === "string" && m) return m;
    } catch {
      /* not JSON: fall through */
    }
    if (!e.message || e.message === "Unknown error") return body.slice(0, 300);
  }
  return e.message;
}
