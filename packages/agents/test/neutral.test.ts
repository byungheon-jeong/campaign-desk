import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildSummariseCall } from "../src/memory/summarise.js";
import { buildAskCall } from "../src/player/ask.js";
import { buildInterpretCall } from "../src/player/interpret.js";
import { buildNarrateCall } from "../src/player/narrate.js";
import { buildResearchCall } from "../src/research/research.js";
import { buildRefereeCall } from "../src/truth/referee.js";
import { buildRevealCall } from "../src/truth/reveal.js";
import { digest, HIDDEN_A, makeWorld, order, situation, view } from "./fixtures.js";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

/** Words that belong to one campaign. None may appear anywhere in the source: not in prompts, code or comments. */
const CAMPAIGN_WORDS = /Charles|Wellington|Wellesley|1811|Peninsula|French|British|Portug|Napoleon/;

describe("the app is not about one campaign", () => {
  it("no source file names a campaign's people, places, dates or armies", () => {
    const all = files(src);
    expect(all.length).toBeGreaterThan(15);
    for (const file of all) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => expect(line, `${relative(src, file)}:${i + 1}`).not.toMatch(CAMPAIGN_WORDS));
    }
  });

  it("the standing instructions of every role are the same whatever the campaign", () => {
    const world = makeWorld(HIDDEN_A);
    const systems = [
      buildInterpretCall({ view, situation, orderText: "A" }).system,
      buildNarrateCall({ view, previous: situation, order, digest }).system,
      buildAskCall({ view, situation, question: "?", history: [] }).system,
      buildRefereeCall({ world, situation, order, recent: [] }).system,
      buildRevealCall({ world, situation, question: "?" }).system,
      buildResearchCall({ question: "?", setting: "A campaign.", now: "1700-01-01T08:00", known: [] }).system,
      buildSummariseCall({ audience: "player", entries: [], setting: "A campaign." }).system,
    ];
    for (const s of systems) {
      expect(s).not.toMatch(CAMPAIGN_WORDS);
      // Nothing from the fixtures' campaign has found its way into the fixed part.
      for (const name of [view.character.name, "Taylor", "Reynier", "Sabugal", view.campaignName]) expect(s).not.toContain(name);
    }
  });

  it("the character's name and the setting come from the campaign's own content", () => {
    const other = { ...view, campaignName: "Another war", character: { ...view.character, name: "Aurelia" }, background: "Aurelia commands a legion on the northern frontier." };
    const call = buildAskCall({ view: other, situation, question: "Where am I?", history: [] });
    expect(call.context).toContain("# What Aurelia knows (Aurelia is the player's character)");
    expect(call.context).toContain("The campaign's own brief");
    expect(call.context).toContain("Aurelia commands a legion on the northern frontier.");
    expect(call.system).toContain("the campaign's own brief");

    const world = makeWorld(HIDDEN_A);
    const referee = buildRefereeCall({ world, situation, order, recent: [] });
    expect(referee.system).toContain("the campaign's own brief");
    expect(referee.context).toContain("The campaign's own brief (known to the player");
    expect(referee.context).toContain("The campaign's own brief, hidden part (never shown to the player)");
    expect(referee.context).toContain(`The player's character is ${world.people[0]!.name} [${world.player.personId}]`);
    expect(referee.context).toContain(HIDDEN_A.background);
  });
});
