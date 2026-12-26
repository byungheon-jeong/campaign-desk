/**
 * The story so far, as memory entries. Each file in this folder is plain text to be filed on the
 * shelf: one entry per episode, subject or person. Nothing here is read from outside the repository.
 *
 * Audience rules (see ../../NOTES.md, section 9):
 *   player  = what Charles lived through or knows
 *   hidden  = true in the story but unknown to Charles (the referee may use it)
 *   outside = out of character: comparisons with real history, open questions, design rulings
 */
import type { z } from "zod";
import type { MemoryEntry } from "@desk/contracts";

export type StoryEntry = {
  /** Becomes the id "story-<slug>". Never reuse or rename one once a campaign has been started. */
  slug: string;
  audience: "player" | "hidden" | "outside";
  title: string;
  /** Start of the episode. Day or month precision is padded: see NOTES.md. Absent for standing subjects. */
  gameDate?: string;
  tags: string[];
  text: string;
  /** Outside notes only: tells real history of this war after the campaign's present date. */
  spoiler?: boolean;
};

/** One fixed moment, so that the entries are the same on every machine and every run. */
export const STORY_CREATED_AT = "2026-12-26T00:00:00.000Z";

export function toMemoryInput(e: StoryEntry): z.input<typeof MemoryEntry> {
  return {
    id: `story-${e.slug}`,
    kind: "story",
    audience: e.audience,
    ...(e.gameDate ? { gameDate: e.gameDate } : {}),
    title: e.title,
    text: e.text.trim().replace(/[ \t]*\n[ \t]*/g, "\n"),
    tags: e.tags,
    sources: [],
    spoiler: e.spoiler ?? false,
    createdAt: STORY_CREATED_AT,
  };
}
