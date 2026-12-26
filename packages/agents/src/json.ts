import { z } from "zod";

/**
 * Pulls one JSON object out of a model reply that may wrap it in a code fence or in prose.
 * Returns undefined when nothing parses.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const direct = tryParse(trimmed);
  if (direct !== undefined) return direct;

  for (const m of trimmed.matchAll(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/g)) {
    const fenced = tryParse((m[1] ?? "").trim());
    if (fenced !== undefined) return fenced;
  }

  // Otherwise: the first balanced {...} that parses, scanning past braces inside strings.
  for (let start = trimmed.indexOf("{"); start !== -1; start = trimmed.indexOf("{", start + 1)) {
    const end = balancedEnd(trimmed, start);
    if (end === -1) continue;
    const found = tryParse(trimmed.slice(start, end + 1));
    if (found !== undefined) return found;
  }
  return undefined;
}

function tryParse(s: string): unknown {
  if (!(s.startsWith("{") || s.startsWith("["))) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function balancedEnd(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

/** Models often write null for "nothing here". The contract schemas use absent keys instead. */
export function dropNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((v) => v !== null).map(dropNulls);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== null) out[k] = dropNulls(v);
    return out;
  }
  return value;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** Extract, tidy and validate. Errors are plain lines fit to send back to the model. */
export function parseReply<T>(schema: z.ZodType<T>, text: string): Parsed<T> {
  const raw = extractJson(text);
  if (raw === undefined) return { ok: false, errors: ["The reply was not a JSON object."] };
  const result = schema.safeParse(dropNulls(raw));
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    errors: result.error.issues.slice(0, 20).map((i) => `${i.path.length ? i.path.join(".") : "(top level)"}: ${i.message}`),
  };
}

const UNSUPPORTED = new Set([
  "$schema", "default", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
  "minLength", "maxLength", "pattern", "minItems", "maxItems", "format",
]);

/**
 * JSON Schema for a provider's structured-output setting. Keeps only the keywords that every
 * such feature accepts; the limits it drops are still enforced by zod afterwards.
 */
export function wireSchema(schema: z.ZodType): Record<string, unknown> {
  return strip(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })) as Record<string, unknown>;
}

function strip(node: unknown, isPropertyMap = false): unknown {
  if (Array.isArray(node)) return node.map((n) => strip(n));
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (!isPropertyMap && UNSUPPORTED.has(k)) continue;
    out[k] = strip(v, !isPropertyMap && (k === "properties" || k === "$defs"));
  }
  if (!isPropertyMap && out.type === "object" && out.properties) out.additionalProperties = false;
  return out;
}
