import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MARCH_RATES, REFEREE_SYSTEM, buildRefereeCall } from "../src/truth/referee.js";
import { worldText } from "../src/truth/world-text.js";
import { HIDDEN_A, makeWorld, order, situation } from "./fixtures.js";

/** The engine's own source, read as text: the prompt must state what the code enforces. */
const engine = (file: string) => readFileSync(fileURLToPath(new URL(`../../engine/src/${file}`, import.meta.url)), "utf8");
const constant = (src: string, name: string) => {
  const m = new RegExp(`export const ${name} = ([0-9.]+);`).exec(src);
  if (!m) throw new Error(`engine constant ${name} not found`);
  return Number(m[1]);
};

describe("the referee's instructions agree with the engine", () => {
  const prompt = REFEREE_SYSTEM;
  const effects = engine("effects.ts");

  it("states the engine's marching rates and movement rules", () => {
    expect(MARCH_RATES).toEqual({ foot: constant(effects, "RATE_FOOT"), horse: constant(effects, "RATE_HORSE"), guns: constant(effects, "RATE_GUNS") });
    expect(constant(effects, "NIGHT_FACTOR")).toBe(0.5);
    expect(constant(effects, "MILES_PER_SCHEMATIC_UNIT")).toBe(0.25);
    expect(prompt).not.toMatch(/__[A-Z]+__/);
    expect(prompt).toContain(`${MARCH_RATES.foot} miles an hour for a unit with any men on foot`);
    expect(prompt).toContain(`${MARCH_RATES.horse} for a unit that is all mounted`);
    expect(prompt).toContain(`${MARCH_RATES.guns} for a unit with guns`);
    expect(prompt).toContain("Between sunset and sunrise every rate is halved");
    expect(prompt).toContain("a quarter of a mile for each sketch unit");
    expect(prompt).toContain("never allowed between a place on the east bank and one on the west bank");
    expect(prompt).toContain("from where the unit stood at the start of the turn");
    expect(prompt).toContain("cannot be sent to two different places");
    expect(prompt).not.toContain("about twice");
    expect(prompt).not.toContain("two and a half miles an hour on a road");
  });

  it("says what the player is shown of an open check, and what a sealed check may not hold", () => {
    expect(prompt).toContain("its name, the label of every factor with its number, the odds, and passLine or failLine");
    expect(prompt).toContain("must contain only what the character can see or already knows");
    expect(prompt).toContain("A sealed check's onPass and onFail must contain nothing the character would see");
    for (const kind of ["observe", "lose_track", "reveal_place", "reveal_route", "set_intent", "move_player", "a send_letter addressed to the character"]) expect(prompt).toContain(kind);
    expect(prompt).toContain("First a sealed check for the event itself");
    expect(prompt).toContain("Then an open check with onlyIf on the sealed one");
  });

  it("explains crossings, letters, going with a unit, and how a fact is learned", () => {
    expect(prompt).toContain("but not what the character believes");
    expect(prompt).toContain('an observe whose subject is {"kind":"route","id": that route}');
    expect(prompt).toContain('"from" and "to" are person ids');
    expect(prompt).toContain("he reads the summary and the whole body");
    expect(prompt).toContain("unitId only records which unit he is with; it does not move that unit");
    expect(prompt).toContain('{"kind":"matter","id": a hidden fact\'s id}');
  });

  it("asks for phrases as leak markers, under the engine's own limits", () => {
    const leak = engine("leak.ts");
    expect(constant(leak, "MARKER_MIN_CHARS")).toBe(12);
    expect(constant(leak, "MARKER_MIN_WORDS")).toBe(2);
    expect(prompt).toContain("at least two words and twelve characters");
    expect(prompt).toContain("never be a single word, a bare name");
    expect(prompt).toContain("must not already appear anywhere in what the character knows or in his order");
    expect(prompt).not.toContain("distinctive words or names");
  });

  it("mentions every fault the engine can report", () => {
    // One recognisable piece of each message in validate.ts and effects.ts, against the rule in the prompt that covers it.
    const rules: Array<[RegExp, string]> = [
      [/too many checks/, "No more than five checks"],
      [/is used twice/, "each with its own id"],
      [/does not come before it/, "onlyIf must name a check that comes earlier"],
      [/has no passLine/, "passLine and failLine are both required"],
      [/stopsBecause is empty/, "stopsBecause must not be empty"],
      [/unknown unit/, "Unknown unit, place, person or route ids are refused"],
      [/already exists/, "A newUnitId must not already be in use"],
      [/has no men and no guns/, "at least one man or gun"],
      [/is sent to two places at once/, "cannot be sent to two different places"],
      [/are on different sides and cannot merge/, "Both must be on the same side and already at the same place"],
      [/cannot lose/, "The unit must have that many men of that arm"],
      [/is dead and cannot write/, "A dead person cannot write a letter"],
      [/letters go between person ids/, "are person ids"],
      [/an observation needs a source/, "statement and source must not be empty"],
      [/losing track needs a statement/, "it must not be empty"],
      [/is not a river crossing/, "Only for a route that is listed with a river crossing"],
      [/on opposite banks/, "never allowed between a place on the east bank"],
      [/no crossing on the way will take/, "must go round by one it can"],
      [/in the time allowed/, "must fit inside elapsedMinutes"],
      [/move_player moves no unit/, "that unit must end the turn at the same place"],
      [/contains the guarded phrase/, "Any other observe whose statement or source contains a marker"],
      [/letter to .{1,40} gives away/, "no marker of a fact the character has not learned"],
      [/label of factor/, "the label of every factor"],
      [/already appears in what .{1,40} knows/, "must not already appear anywhere in what the character knows"],
      [/a new force needs/, "a new force needs name, side, strengthText, lon, lat, stance and note"],
      [/there is nothing of that id on the operational sheet to remove/, '"remove" needs a forceId that is on the sheet'],
      [/is outside the operational sheet/, "must lie inside the sheet's bounds"],
      [/unknown theatre place/, "set_theatre_place needs the id of a place on the operational sheet"],
      [/after the end of this turn/, "sortDate must not be after the end of this turn"],
      [/divergence ".{1,20}" needs/, "its when, topic, otl and ittl must not be empty"],
      [/has no operational sheet/, "refused when the campaign has no such sheet"],
      [/has no strategic sheet/, "refused when the campaign has no such sheet"],
      [/the operational and strategic sheets are shown to/, "refused inside a sealed check"],
      [/the wider pictures are shown to .{1,40}, and this gives away something hidden/, "refused if any text in them holds a marker"],
    ];
    const source = engine("validate.ts") + effects;
    for (const [fault, rule] of rules) {
      expect(source, String(fault)).toMatch(fault);
      expect(prompt, rule).toContain(rule);
    }
  });

  it("is what the referee is actually sent, and the record shows a crossing he is wrong about", () => {
    const world = makeWorld(HIDDEN_A);
    expect(buildRefereeCall({ world, situation, order, recent: [] }).system).toBe(REFEREE_SYSTEM);
    expect(worldText(world)).not.toContain("THE CHARACTER STILL BELIEVES");
    const r1 = world.routes.find((r) => r.id === "r1")!;
    r1.knownCrossing = { ...r1.crossing! };
    r1.crossing = { foot: false, horse: false, guns: false, note: "In flood." };
    const text = worldText(world);
    expect(text).toContain("river crossing: foot no, horse no, guns no (In flood.). THE CHARACTER STILL BELIEVES this crossing is: foot yes, horse yes, guns no.");
  });
});
