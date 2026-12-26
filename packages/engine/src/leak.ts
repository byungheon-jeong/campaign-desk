import type { World } from "@desk/contracts";

/** Distinctive words of facts the character has not learned, found in text meant for the player. */
export function leakCheck(world: World, text: string): string[] {
  const t = text.toLowerCase();
  const found: string[] = [];
  for (const f of world.facts) {
    if (f.learnedAt !== undefined) continue;
    for (const m of f.leakMarkers ?? []) {
      if (m.trim() === "") continue;
      if (t.includes(m.toLowerCase()) && !found.includes(m)) found.push(m);
    }
  }
  return found;
}

export const MARKER_MIN_CHARS = 12;
export const MARKER_MIN_WORDS = 2;

/**
 * A leak marker must be a phrase, not a word or a name: a single name such as a general's would
 * make every honest sentence about him fail the leak check. Returns what is wrong, or undefined.
 */
export function markerFault(marker: string): string | undefined {
  const m = marker.trim();
  const words = m.split(/\s+/).filter(Boolean).length;
  if (m.length < MARKER_MIN_CHARS || words < MARKER_MIN_WORDS) {
    return `it must be a phrase of at least ${MARKER_MIN_WORDS} words and ${MARKER_MIN_CHARS} characters, not a single word or name`;
  }
  return undefined;
}

/** Every string anywhere inside a value. */
export function stringsIn(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(stringsIn);
  if (v && typeof v === "object") return Object.values(v).flatMap(stringsIn);
  return [];
}
