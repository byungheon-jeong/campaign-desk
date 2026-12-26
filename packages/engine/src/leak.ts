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
