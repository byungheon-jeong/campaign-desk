import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Effect, PlayerView, RefereePlan, Strategic, Theatre, type World } from "@desk/contracts";
import { createFakeGameMaster } from "../src/index.js";
import { buildAskCall } from "../src/player/ask.js";
import { buildInterpretCall } from "../src/player/interpret.js";
import { buildNarrateCall } from "../src/player/narrate.js";
import { DIVERGENCES_SHOWN, strategicText, theatreText, viewText } from "../src/player/view-text.js";
import { REFEREE_SYSTEM, buildRefereeCall } from "../src/truth/referee.js";
import { worldText } from "../src/truth/world-text.js";
import { digest, HIDDEN_A, makeWorld, order, situation, view } from "./fixtures.js";

/** Both sheets, made up, on an invented coast. */
const theatre = Theatre.parse({
  title: "The western theatre",
  asOf: "1700-05-01T08:00",
  caveat: "From the staff's map.",
  bounds: { west: -10, south: 36, east: 0, north: 44 },
  coast: [],
  places: [
    { id: "tp-fort", name: "Greywall", lon: -6.5, lat: 40.5, kind: "fortress", held: "french", note: "Provisioned for a month." },
    { id: "tp-port", name: "Saltmouth", lon: -9, lat: 38.7, kind: "port", held: "allied" },
  ],
  forces: [
    { id: "tf-main", name: "The Field Army", side: "allied", commander: "Lord Chief", strengthText: "about 40,000", lon: -7.5, lat: 40.5, stance: "advancing", heading: [[-7, 40.5], [-6.5, 40.5]], note: "Follows the retreat.", certainty: "certain" },
    { id: "tf-corps", name: "The Second Corps", side: "french", strengthText: "about 9,500", lon: -6.6, lat: 40.5, stance: "holding", note: "Rearguard on the river.", tacticalUnitIds: ["reynier"], certainty: "probable", asOfText: "reported 3 hours ago by scouts on the ridge" },
    { id: "tf-south", name: "The Southern Army", side: "french", strengthText: "about 20,000", lon: -9, lat: 37.6, stance: "raiding", heading: [[-9, 36.6]], note: "Loose in the south.", certainty: "guess" },
  ],
  focus: { lon: -6.6, lat: 40.45, label: "the valley of the sketch" },
});
const strategic = Strategic.parse({
  asOf: "1700-05-01T08:00",
  headline: "The invasion has failed.",
  summary: "LONG-SUMMARY that is not copied into the prompt.",
  fronts: [{ id: "north", name: "The frontier", situation: "The enemy retires on the fortress.", tide: "allied" }],
  politics: [{ id: "home", place: "The capital", title: "The ministry wavers", text: "POLITICS-BODY not copied." }],
  powers: [],
  divergences: [1, 2, 3, 4, 5].map((n) => ({ id: `d${n}`, when: `169${n}`, sortDate: `169${n}-01-01T00:00`, topic: `Change ${n}`, otl: `Real ${n}.`, ittl: `Here ${n}.`, basis: "played" as const })),
  watch: ["Whether Greywall holds."],
});
const wideView = PlayerView.parse({ ...view, theatre, strategic });
const wideWorld = (): World => ({ ...makeWorld(HIDDEN_A), theatre: structuredClone(theatre), strategic: structuredClone(strategic) });

describe("the wider pictures in the player's roles", () => {
  it("renders each force with stance, heading in words, certainty and age", () => {
    const t = theatreText(theatre);
    expect(t).toContain("- The Field Army (own side; Lord Chief): about 40,000; about 50 miles west of Greywall; advancing, heading east towards Greywall. Follows the retreat. (certain)");
    expect(t).toContain("- The Second Corps (enemy): about 9,500; near Greywall; holding. Rearguard on the river. (probable; reported 3 hours ago by scouts on the ridge)");
    expect(t).toContain("- The Southern Army (enemy): about 20,000; about 75 miles south of Saltmouth; raiding, heading south towards about 145 miles south of Saltmouth. Loose in the south. (guess)");
    expect(t).toContain("- Greywall (fortress): held by the enemy. Provisioned for a month.");
    expect(t).toContain("The tactical sketch lies near Greywall (the valley of the sketch).");
    expect(t).not.toContain("[tf-main]");
    expect(t).not.toContain("STANDS FOR");
  });

  it("renders the strategic picture compactly: titles only, and the latest three differences", () => {
    const s = strategicText(strategic);
    expect(DIVERGENCES_SHOWN).toBe(3);
    expect(s).toContain("As understood at 1700-05-01T08:00: The invasion has failed.");
    expect(s).toContain("- The frontier (going his side's way): The enemy retires on the fortress.");
    expect(s).toContain("- The capital: The ministry wavers");
    expect(s).toContain("- Whether Greywall holds.");
    expect(s).toContain("5 on the list. The latest 3:");
    expect(s).toContain("- 1695, Change 5. Really: Real 5. Here: Here 5.");
    expect(s).toContain("Change 3");
    expect(s).not.toContain("Change 2");
    expect(s).not.toContain("LONG-SUMMARY");
    expect(s).not.toContain("POLITICS-BODY");
    expect(strategicText({ ...strategic, divergences: [] })).toContain("Differences from real history: none listed.");
  });

  it("gives both pictures to interpret, narrate and ask, and leaves them out when the campaign has none", () => {
    const calls = [
      buildInterpretCall({ view: wideView, situation, orderText: "A" }),
      buildNarrateCall({ view: wideView, previous: situation, order, digest }),
      buildAskCall({ view: wideView, situation, question: "Where is the army?", history: [] }),
    ];
    for (const c of calls) {
      const all = `${c.context}\n${c.task}`;
      expect(all).toContain("## The operational picture");
      expect(all).toContain("The Field Army (own side; Lord Chief)");
      expect(all).toContain("## The strategic picture");
      expect(all).toContain("The invasion has failed.");
    }
    expect(viewText(view)).not.toContain("operational picture");
    expect(viewText(view)).not.toContain("strategic picture");
    const ask = buildAskCall({ view, situation, question: "?", history: [] }).system;
    expect(ask).toContain("Questions about the wider war");
    expect(ask).toContain("are answered from the record's two wider pictures");
    expect(ask).toContain("do not fill the gap from your own knowledge of the period");
  });
});

describe("the wider pictures and the referee", () => {
  it("shows the referee both sheets with the ids and bounds it needs", () => {
    const text = worldText(wideWorld());
    expect(text).toContain("## The operational sheet (SHOWN TO THE PLAYER");
    expect(text).toContain("- [tf-main] The Field Army");
    expect(text).toContain("Position -7.5, 40.5.");
    expect(text).toContain("STANDS FOR tactical unit [reynier]: on the player's sheet its certainty, age and strength are taken from the character's own beliefs");
    expect(text).toContain("- [tp-fort] Greywall (fortress): held by the enemy; -6.5, 40.5");
    expect(text).toContain("The sheet runs from longitude -10 to 0 and latitude 36 to 44");
    expect(text).toContain("## The strategic sheet (SHOWN TO THE PLAYER");
    expect(text).toContain("- [north] The frontier");
    expect(text).toContain("- [home] The capital: The ministry wavers");
    expect(text).toContain("- [d5] 1695, Change 5.");
    expect(text).toContain("Earlier ones, by id: [d1] Change 1 (1691); [d2] Change 2 (1692)");
    expect(buildRefereeCall({ world: wideWorld(), situation, order, recent: [] }).context).toContain("[tf-corps] The Second Corps");
    const none = worldText(makeWorld(HIDDEN_A));
    expect(none).toContain("This campaign has no operational sheet. Do not use update_theatre_force or set_theatre_place.");
    expect(none).toContain("This campaign has no strategic sheet. Do not use update_strategic or note_divergence.");
  });

  it("explains the three sheets, when to change them, and that they are the player's", () => {
    const p = REFEREE_SYSTEM;
    expect(p).toContain("## The three sheets");
    for (const sheet of ["- Tactical:", "- Operational:", "- Strategic:"]) expect(p).toContain(sheet);
    expect(p).toContain("must never carry hidden truth");
    expect(p).toContain('every change to them is announced to him in a line beginning "The wider picture:"');
    expect(p).toContain("refuses all four inside a sealed check");
    expect(p).toContain("every update_theatre_force, set_theatre_place, update_strategic and note_divergence, since the operational and strategic sheets are shown to the player");
    // When: news has had time to arrive, a force has demonstrably moved, play departs from real history.
    expect(p).toContain("only when word of it would by now have reached his side");
    expect(p).toContain("Judge how fast news travels from the campaign's own brief and record, not from general knowledge");
    expect(p).toContain("no sooner than a letter sent from that place at that moment would reach his commander");
    expect(p).toContain("A force on the operational sheet has demonstrably moved");
    expect(p).toContain("not merely true");
    expect(p).toContain("only up to the campaign's present date: never what really happened afterwards");
    // The engine's digest prefix is the one the prompt names.
    const effects = readFileSync(fileURLToPath(new URL("../../engine/src/effects.ts", import.meta.url)), "utf8");
    expect(effects).toContain('export const WIDER_PREFIX = "The wider picture: ";');
  });

  it("gives the exact shape of each of the four effects, and each shape is one the contract accepts", () => {
    const p = REFEREE_SYSTEM;
    const shapes = [
      '{"type":"update_theatre_force","forceId","name"?,"side"?,"commander"?,"strengthText"?,"lon"?,"lat"?,"stance"?,"heading"?:[[lon,lat],...],"note"?,"certainty"?,"echelon"?,"branch"?,"remove"?}',
      '{"type":"set_theatre_place","placeId","held","note"?}',
      '{"type":"update_strategic","headline"?,"summary"?,"fronts"?:[{"id","name","situation","tide"}],"politics"?:[{"id","place","title","text"}],"watch"?:[...]}',
      '{"type":"note_divergence","divergence":{"id","when","sortDate","topic","otl","ittl","consequence"?,"basis"}}',
    ];
    for (const s of shapes) expect(p).toContain(s);
    // Every key the prompt names is a key of the contract's effect, and no key of the contract is left out.
    const keysOf = (type: string) => Object.keys((Effect.options.find((o) => o.shape.type.value === type)! as { shape: Record<string, unknown> }).shape).sort();
    const named = (shape: string) => [...shape.matchAll(/"([A-Za-z]+)"\??(?=[,:}])/g)].map((m) => m[1]!).filter((k) => k !== "type").sort();
    expect(named(shapes[0]!).filter((k) => !["lon,lat"].includes(k))).toEqual(keysOf("update_theatre_force").filter((k) => k !== "type"));
    expect(named(shapes[1]!)).toEqual(keysOf("set_theatre_place").filter((k) => k !== "type"));
    expect([...new Set(named(shapes[2]!))].filter((k) => !["id", "name", "situation", "tide", "place", "title", "text"].includes(k))).toEqual(keysOf("update_strategic").filter((k) => k !== "type"));
    expect(named(shapes[3]!).filter((k) => k !== "divergence")).toEqual(Object.keys(Strategic.shape.divergences.element.shape).sort());
    // The stances, tides and holders the prompt lists are the contract's.
    for (const v of Theatre.shape.forces.element.shape.stance.options) expect(p).toContain(`"${v}"`);
    for (const v of Strategic.shape.fronts.element.shape.tide.options) expect(p).toContain(`"${v}"`);
    for (const v of Theatre.shape.places.element.shape.held.options) expect(p).toContain(`"${v}"`);
    for (const v of Strategic.shape.divergences.element.shape.basis.options) expect(p).toContain(`"${v}"`);
  });

  it("the fake referee restates the strategic sheet's watch list when there is one, and stays valid", async () => {
    const gm = createFakeGameMaster();
    const withSheet = RefereePlan.parse((await gm.referee({ world: wideWorld(), situation, order, recent: [] })).value);
    expect(withSheet.always).toEqual([{ type: "update_strategic", fronts: [], politics: [], watch: ["Whether Greywall holds."] }]);
    for (const c of withSheet.checks) expect([...c.onPass, ...c.onFail].some((e) => e.type === "update_strategic")).toBe(false);
    const without = RefereePlan.parse((await gm.referee({ world: makeWorld(HIDDEN_A), situation, order, recent: [] })).value);
    expect(without.always).toEqual([]);
  });
});
