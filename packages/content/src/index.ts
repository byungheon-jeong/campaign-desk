import { World, Situation } from "@desk/contracts";
import { rawWorld, rawSituation } from "./opening";

export { ENEMY_UNITS_KNOWN_TO_CHARLES, ENEMY_UNITS_NOT_KNOWN_TO_CHARLES, PLAYER_COMMAND_TOTALS } from "./opening";

/** The hidden truth at 15:00 on 27 March 1811. Parsed on every call, so a mistake fails loudly. Returns a fresh copy. */
export function openingWorld(): World {
  return World.parse(structuredClone(rawWorld));
}

/** The decision as the game master last posed it. Built only from what Charles knows. */
export function openingSituation(): Situation {
  return Situation.parse(structuredClone(rawSituation));
}
