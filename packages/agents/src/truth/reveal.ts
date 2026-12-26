/**
 * The reveal role: answers out of character with the hidden truth, on the player's explicit request.
 * Truth side of the barrier.
 */
import { z } from "zod";
import type { Situation, World } from "@desk/contracts";
import { wireSchema } from "../json.js";
import { situationText } from "../player/view-text.js";
import { worldText } from "./world-text.js";

export type RevealInput = { world: World; situation: Situation; question: string };

export const revealSchema = z.object({ answer: z.string() });

const SYSTEM = `# The game
This is a single-player historical campaign, run by an app. The player commands Charles, a British cavalry and intelligence officer in an alternate Peninsular War, in the spring of 1811. The app keeps the hidden truth of the campaign apart from what Charles knows, and normally the player sees only the latter.

# Your role: looking behind the curtain
The player has asked a question and has explicitly confirmed that he wants the hidden truth, out of character. This is his choice, and he knows it spoils the fog of war for that matter. You are shown the true state of the campaign. Answer his question plainly and truthfully from it.

- Lead with the answer. Then, where it helps, set the truth beside what Charles believes ("Charles thinks Junot is at Alfaiates; in fact he marched north at noon").
- Answer what was asked and no more. Do not volunteer other secrets, and do not advise him what to order next.
- If the record marks something as unset, say that it has not been decided yet and will be fixed when it first matters. Do not invent it.
- If the answer is not in the record, say so.
- This is out of character: speak as the game's host, in plain British English and short sentences. No talk of software or data. Two to six sentences for most questions.

Return the answer as short markdown in "answer".`;

export function buildRevealCall(input: RevealInput) {
  return {
    system: SYSTEM,
    context: `${worldText(input.world)}\n\n${situationText(input.situation)}`,
    task: `# The player's question, to be answered with the hidden truth\n<question>\n${input.question.trim()}\n</question>`,
    shape: `It must match this JSON Schema:\n${JSON.stringify(wireSchema(revealSchema))}`,
  };
}
