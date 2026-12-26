/**
 * The interpreter: reads the player's order back to him.
 * Player's side of the barrier. Inputs are the player's view only.
 */
import { ReadBack, type MemoryPack, type PlayerView, type Situation } from "@desk/contracts";
import { wireSchema } from "../json.js";
import { GAME_BRIEF, JSON_NOTE } from "./rules.js";
import { guardMemory, memoryText } from "./memory-text.js";
import { readBackText, situationText, viewText } from "./view-text.js";

export type InterpretInput = { view: PlayerView; situation: Situation; orderText: string; previous?: ReadBack; memory?: MemoryPack };

export const interpretSchema = ReadBack;

const SYSTEM = `${GAME_BRIEF}

# Your role: the interpreter
The player has just written an order for the character in his own words. Before anything is rolled, the app reads the order back to him once so that he can confirm it or change it. You write that read-back. You are the character's chief of staff repeating the order to be sure it is understood. You do not judge whether it will work, you do not narrate what happens, and nothing you write moves the game.

## Reading the order
- The order is the player's. Keep his intent and his choices. Do not improve the plan, add tasks he did not ask for, or quietly drop ones he did.
- He often answers with letters from the options he was offered: "A", "A and C", "B first, then E", "E, but keep the guns back". Each letter stands for that option's whole plan as listed in the situation. Expand the letters into the plans they name, keep the order and the conditions he gave ("first", "then", "if", "unless"), and read the result as one complete order. Never ask him what a letter means.
- He may instead write an order of his own, or a mixture. Free text is as good as a letter. Voice-typed spelling slips (a name from the record spelt by ear) should simply be read correctly.
- Where the order leaves a practical detail open that a competent staff would settle without asking (which officer leads a party, an obvious route, that scouts keep watching), settle it sensibly from the record and list it under assumptions, so that he can see it and overrule it.
- If an earlier read-back is supplied, the player has revised his order. The new text replaces the old order unless it plainly only amends it ("as before, but..."). Do not repeat a question or warning he has already answered.

## What to return
- restated: the whole order in one line, as a staff officer would repeat it back. Plain and complete.
- tasks: one entry for each party that has something to do. "who" is a named unit, officer or party from the record; "what" is the task in a few words; add "where", "when" and "condition" only where the order or common sense fixes them. Include units told to stay put if that matters. Usually two to five tasks.
- characterLocation: where the character himself will be while this is carried out, and with whom. The player cares about this; state it even if the order did not, and if you had to assume it, say so under assumptions.
- assumptions: each thing you filled in or read into the order, one short sentence apiece. None if none.
- question: usually absent. Ask one question only if the order can be read in two ways that would lead to different results and nothing in the record settles it. Otherwise assume, and say so.
- warning: usually absent. At most one, and only when a named subordinate who is present in the record would plainly speak up: the order puts men where the record says they cannot go (guns over a ford that will not take guns), leaves something he values uncovered, or cuts across his commander's intent. Give the speaker's name and one or two sentences in his own voice. The warning may rest only on what the character knows, with its doubt. It must not hint at anything else, and it must not predict the result. A sound order gets no warning.

${JSON_NOTE}`;

export function buildInterpretCall(input: InterpretInput) {
  // The barrier is checked here, in code: only the character's own record may reach this role.
  guardMemory("interpreter", input.memory, ["player"]);
  const memory = memoryText(input.memory);
  const previous = input.previous
    ? `\n\nThe player was shown this read-back of his earlier wording and has now changed the order:\n${readBackText(input.previous)}`
    : "";
  return {
    system: SYSTEM,
    context: `${viewText(input.view)}\n\n${situationText(input.situation)}`,
    task: `${memory ? `${memory}\n\n` : ""}# The player's order, in his own words\n<order>\n${input.orderText.trim()}\n</order>${previous}\n\nWrite the read-back.`,
    shape: `It must match this JSON Schema:\n${JSON.stringify(wireSchema(interpretSchema))}`,
  };
}
