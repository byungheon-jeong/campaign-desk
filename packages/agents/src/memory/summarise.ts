/**
 * The chronicler: folds a batch of older entries of one audience into a chapter.
 * It sees those entries and one line on the setting, and nothing else, so a chapter can
 * never hold more than the entries it replaces.
 */
import { z } from "zod";
import type { MemoryAudience, MemoryEntry } from "@desk/contracts";
import { wireSchema } from "../json.js";
import { entryText } from "../player/memory-text.js";

export type SummariseInput = { audience: MemoryAudience; entries: MemoryEntry[]; setting: string };

/** A chapter is asked to be about 250 words; this is the point past which it is sent back. */
export const CHAPTER_MAX_WORDS = 320;

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export const summariseSchema = z.object({
  title: z.string().trim().min(1),
  text: z
    .string()
    .trim()
    .min(1)
    .refine((t) => words(t) <= CHAPTER_MAX_WORDS, { message: `The chapter is too long. Keep it to about 250 words (${CHAPTER_MAX_WORDS} at the very most).` }),
  tags: z
    .array(z.string())
    .max(24)
    .transform((tags) => [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))]),
});
export type SummariseOutput = z.infer<typeof summariseSchema>;

const SYSTEM = `# The game
This is a single-player historical campaign, run by an app that keeps a long record of play. The record is a shelf of dated entries. When the entries for old turns pile up, the oldest batch is folded into one chapter, and from then on the chapter stands in their place in everyday use. You are the chronicler: you write that chapter. These instructions are the same for every campaign; one line on the setting is given with the entries.

# Your role: the chronicler
You are given a batch of entries, oldest first, all written for one audience, and nothing else. Write one chapter that a reader could rely on in place of them.

- Add nothing. Every statement in the chapter must come from the entries. Do not explain, judge, foreshadow or fill gaps from your own knowledge of the period, and do not say how things turned out later: you do not know, and the entries are all there is.
- Keep exactly: names of people, places and units; dates and times; numbers (strengths, losses, distances, odds and dice where the entries give them); and promises, orders and undertakings, with who made them to whom. Copy these as written. Do not round a number or tidy a name.
- Keep doubt as doubt. A report stays a report, with who made it; a guess stays a guess. Do not turn what someone believed into what was so.
- Keep what later play may need: what was decided and why, what was tried and how it came out, who is where at the end of the span, what is still owed or unresolved. Drop scene-setting, repetition and anything a later entry in the batch has overtaken, unless the change itself matters.
- Tell it in order, in the past tense, in plain English (UK spelling) and short sentences. One or two short paragraphs; no headings, no lists, no talk of software, entries or summaries.
- At most about 250 words. A short batch needs fewer.

The audience tells you whose record this is, and the chapter stays in it:
- "player": what the player's character lived through and knows. Write only what he saw, did and was told.
- "hidden": the referee's private record: reasoning, dice the player could not see, what other commanders did and intended. Keep those; they are the point of it.
- "outside": notes on real history. Keep each claim with the source it came from.

## What to return
- title: a short title for the span, naming its main matter and its dates ("The crossing and the night march, 3 to 5 of the month" in the entries' own terms).
- text: the chapter.
- tags: the names of the people, places and units the chapter concerns, lower case, up to about twelve, for finding it again. Names only, taken from the entries.`;

export function buildSummariseCall(input: SummariseInput) {
  const entries = input.entries.map((e) => entryText(e, false)).join("\n\n");
  return {
    system: SYSTEM,
    context: `# The setting, in one line\n${input.setting.trim()}`,
    task: `# The entries to fold into one chapter\nAudience: "${input.audience}". ${input.entries.length} ${input.entries.length === 1 ? "entry" : "entries"}, oldest first.\n\n${entries}\n\nWrite the chapter.`,
    shape: `It must match this JSON Schema:\n${JSON.stringify(wireSchema(summariseSchema))}`,
  };
}
