/** The rank and arm a formation is drawn with. Reckoned only from what the caller passes in. */
import type { Branch, Component, Echelon } from "@desk/contracts";

export function echelonOfMen(men: number): Echelon {
  if (men >= 25000) return "army";
  if (men >= 6000) return "corps";
  if (men >= 3000) return "division";
  if (men >= 700) return "brigade";
  return "detachment";
}

const WORDS: Array<[RegExp, Echelon]> = [
  [/\bgarrison\b/i, "garrison"],
  [/\b(guerrill\w*|partisans?|bands?|irregulars?)\b/i, "irregulars"],
  [/\barmy\b/i, "army"],
  [/\bcorps\b/i, "corps"],
  [/\bdivisions?\b/i, "division"],
  [/\bbrigades?\b/i, "brigade"],
  [/\b(patrol|picquet|picket|piquet|outpost|party|escort|troop|squadron|company|scouts?|vedettes?)\b/i, "detachment"],
];

/** What the words say it is, if they say. */
export function echelonOfWords(text: string): Echelon | undefined {
  for (const [re, e] of WORDS) if (re.test(text)) return e;
  return undefined;
}

export function branchOfWords(text: string): Branch {
  if (/\b(dragoons?|lancers?|hussars?|chasseurs?|cavalry|horse|horsemen|troopers?|squadrons?)\b/i.test(text)) return "cavalry";
  if (/\b(guns|artillery|battery|batteries|gunners)\b/i.test(text) && !/\b(infantry|foot|rifle\w*|battalions?|corps|division|brigade|army)\b/i.test(text)) return "artillery";
  return "infantry";
}

export function branchOfComposition(parts: Component[]): Branch {
  let foot = 0, horse = 0, guns = 0;
  for (const c of parts) {
    if (c.arm === "horse" || c.arm === "lancers") horse += c.men;
    else if (c.arm === "gunners") guns += c.men;
    else foot += c.men;
  }
  const all = foot + horse + guns;
  if (all === 0) return "infantry";
  if (horse / all >= 0.7) return "cavalry";
  if (guns / all >= 0.7) return "artillery";
  if (horse / all >= 0.3) return "mixed";
  return "infantry";
}
