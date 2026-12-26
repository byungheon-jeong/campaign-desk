/**
 * @desk/engine. Pure: no I/O, no clock, no model calls.
 * The public surface is exactly what the contract lists for this package.
 */
import type { Side, Turn, TurnPublic, TurnState, World } from "@desk/contracts";

export { buildPlayerView } from "./view.ts";
export { validatePlan } from "./validate.ts";
export { resolveTurn, oddsFor, publicRolls } from "./resolve.ts";
export { leakCheck } from "./leak.ts";
export { addMinutes, formatGameTime } from "./time.ts";
export { chronicleEntries, memoryTerms, settingLine } from "./memory.ts";

const NEXT: Record<TurnState, TurnState[]> = {
  situation: ["drafted"],
  // A new revision stays "drafted"; cancel goes back to "situation"; Commit is the only way on.
  drafted: ["drafted", "situation", "committed"],
  committed: ["planned"],
  planned: ["rolled"],
  rolled: ["narrated"],
  narrated: [],
};

/** The turn's state machine. Dice ("rolled") can only follow "planned", which can only follow "committed". */
export function canTransition(from: TurnState, to: TurnState): boolean {
  return NEXT[from]?.includes(to) ?? false;
}

/** The turn as the browser may see it: no plan, no seed, no raw rolls. */
export function toPublicTurn(turn: Turn): TurnPublic {
  const { plan: _plan, seed: _seed, rolls: _rolls, ...rest } = turn;
  return structuredClone(rest);
}

/** Every man in the world, or on one side. Only losses may change this. */
export function totalMen(world: World, side?: Side): number {
  let n = 0;
  for (const u of world.units) {
    if (side !== undefined && u.side !== side) continue;
    for (const c of u.composition) n += c.men;
  }
  return n;
}
