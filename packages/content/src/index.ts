import { World, Situation, MemoryEntry } from "@desk/contracts";
import { rawWorld, rawSituation } from "./opening";
import { rawStory, toMemoryInput } from "./story/index";

export { ENEMY_UNITS_KNOWN_TO_CHARLES, ENEMY_UNITS_NOT_KNOWN_TO_CHARLES, PLAYER_COMMAND_TOTALS } from "./opening";

/** The hidden truth at 15:00 on 27 March 1811. Parsed on every call, so a mistake fails loudly. Returns a fresh copy. */
export function openingWorld(): World {
  return World.parse(structuredClone(rawWorld));
}

/** The decision as the game master last posed it. Built only from what Charles knows. */
export function openingSituation(): Situation {
  return Situation.parse(structuredClone(rawSituation));
}

/**
 * The story before the opening, 1799 to 27 March 1811, as memory entries for the shelf (kind "story").
 * Parsed on every call; ids and createdAt are fixed, so loading them twice gives the same entries.
 * "player" entries are what Charles lived through or knows; "hidden" and "outside" are for the referee
 * and for out-of-character answers. See NOTES.md, section 9.
 */
export function storyEntries(): MemoryEntry[] {
  return rawStory.map((e) => MemoryEntry.parse(toMemoryInput(e)));
}
