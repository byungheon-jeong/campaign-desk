import { describe, expect, it } from "vitest";
import { PlayerView, Strategic, Theatre } from "@desk/contracts";
import type { Turn, World } from "@desk/contracts";
import { buildPlayerView, chronicleEntries, leakCheck, resolveTurn, validatePlan } from "../src/index.ts";
import { eyesRadius, tierOf } from "../src/fog.ts";
import { check, makeWorld, order, plan, type EffectInput } from "./fixture.ts";

/** The fixture's world with an operational and a strategic sheet. All of it made up. */
function wide(): World {
  const w = makeWorld();
  w.theatre = Theatre.parse({
    title: "The northern theatre",
    asOf: "1811-03-26T08:00",
    caveat: "Drawn from the staff's map.",
    bounds: { west: -10, south: 36, east: 0, north: 44 },
    coast: [[[-9, 38], [-9, 42]]],
    places: [
      { id: "tp-fort", name: "Greywall", lon: -6.5, lat: 40.6, kind: "fortress", held: "french" },
      { id: "tp-port", name: "Saltmouth", lon: -9, lat: 38.7, kind: "port", held: "allied" },
    ],
    forces: [
      { id: "tf-enemy", name: "The Enemy Corps", side: "french", strengthText: "about 11,000", lon: -7, lat: 40.3, stance: "holding", heading: [[-6.5, 40.6]], note: "Covers the retreat.", tacticalUnitIds: ["enemy1"], certainty: "certain" },
      { id: "tf-south", name: "The Southern Army", side: "french", strengthText: "about 20,000", lon: -6, lat: 37.5, stance: "besieging", note: "Lies before the southern fortress.", certainty: "probable" },
      { id: "tf-own", name: "The Light Brigade", side: "allied", strengthText: "about 1,000", lon: -7.1, lat: 40.3, stance: "holding", note: "Hidden west of the river.", tacticalUnitIds: ["bde"] },
    ],
    focus: { lon: -7, lat: 40.3, label: "The valley" },
  });
  w.strategic = Strategic.parse({
    asOf: "1811-03-26T08:00",
    headline: "The enemy falls back to the frontier.",
    summary: "The invasion has failed.",
    fronts: [{ id: "north", name: "The northern frontier", situation: "The enemy retires.", tide: "allied" }],
    politics: [{ id: "home", place: "The capital", title: "The ministry wavers", text: "Votes are counted nightly." }],
    powers: [],
    divergences: [
      { id: "d1", when: "1806", sortDate: "1806-06-01T00:00", topic: "The first change", otl: "It went one way.", ittl: "It went another.", basis: "settled" },
      { id: "d3", when: "1810", sortDate: "1810-09-01T00:00", topic: "The third change", otl: "A.", ittl: "B.", basis: "played" },
    ],
    watch: ["Whether the fortress holds."],
  });
  return w;
}

const belief = (over: Partial<Extract<Parameters<typeof tierOf>[0], { own: false }>> = {}) =>
  tierOf({ own: false, confidence: "probable", basis: "told", ageHours: 0.5, staleAfterHours: 12, lost: false, otherSidePosition: true, ...over });

describe("tiers", () => {
  it("own units: clear under his eye, likely by report", () => {
    expect(tierOf({ own: true, underEye: true })).toBe("clear");
    expect(tierOf({ own: true, underEye: false })).toBe("likely");
  });
  it("clear: seen or certain, and fresh", () => {
    expect(belief({ basis: "saw" })).toBe("clear");
    expect(belief({ confidence: "certain" })).toBe("clear");
    expect(belief({ confidence: "certain", basis: "saw", ageHours: 1.9 })).toBe("clear");
  });
  it("likely: probable, or seen or certain but ageing", () => {
    expect(belief()).toBe("likely");
    // An enemy position is fresh for two hours at most, however slowly the belief goes stale.
    expect(belief({ confidence: "certain", basis: "saw", ageHours: 2, staleAfterHours: 48 })).toBe("likely");
    // Ground and friends keep to the third: 3.9 of 12 hours is fresh, 4 is not.
    expect(belief({ confidence: "certain", ageHours: 3.9, otherSidePosition: false })).toBe("clear");
    expect(belief({ confidence: "certain", ageHours: 4, otherSidePosition: false })).toBe("likely");
    expect(belief({ basis: "saw", ageHours: 1.5, staleAfterHours: 3 })).toBe("likely");
  });
  it("unknown: a guess, a rumour, anything stale, anything lost", () => {
    expect(belief({ confidence: "guess", basis: "saw" })).toBe("unknown");
    expect(belief({ confidence: "rumour" })).toBe("unknown");
    expect(belief({ confidence: "certain", basis: "saw", ageHours: 12.5 })).toBe("unknown");
    expect(belief({ confidence: "certain", basis: "saw", lost: true })).toBe("unknown");
  });
  it("every marker in the view carries its tier", () => {
    const w = makeWorld();
    const tiers = (x: World) => Object.fromEntries(buildPlayerView(x).markers.map((m) => [m.id, m.tier]));
    expect(tiers(w)).toEqual({ "own:bde": "clear", "own:picket": "likely", "belief:b1": "likely" });
    w.beliefs[0]!.basis = "saw";
    w.beliefs[0]!.observedAt = "1811-03-27T14:00";
    expect(tiers(w)["belief:b1"]).toBe("clear");
    w.beliefs[0]!.observedAt = "1811-03-27T13:00"; // two hours old: fresh by the third (6 h), not for an enemy
    expect(tiers(w)["belief:b1"]).toBe("likely");
    w.beliefs[0]!.observedAt = "1811-03-27T08:00";
    expect(tiers(w)["belief:b1"]).toBe("unknown");
    w.beliefs[0]!.observedAt = "1811-03-27T14:30";
    w.beliefs[0]!.confidence = "rumour";
    expect(tiers(w)["belief:b1"]).toBe("unknown");
    w.beliefs[0]!.confidence = "certain";
    w.beliefs[0]!.state = "lost";
    expect(tiers(w)["belief:b1"]).toBe("unknown");
  });
});

describe("sight", () => {
  const flat = { title: "t", caveat: "c", rivers: [], labels: [], terrain: [] };
  const open = { kind: "village" as const, x: 50, y: 50 };

  it("eyes: six units on open ground, more on a height, capped in a wood, halved at night", () => {
    expect(eyesRadius(flat, open, false)).toBe(6);
    expect(eyesRadius(flat, open, true)).toBe(3);
    expect(eyesRadius(flat, { ...open, kind: "wood" }, false)).toBe(3);
    expect(eyesRadius(flat, { ...open, kind: "wood" }, true)).toBe(1.5);
    const wooded = { ...flat, terrain: [{ id: "w", kind: "wood" as const, points: [[40, 40], [60, 40], [60, 60], [40, 60]] as Array<[number, number]>, relief: 1, invented: true }] };
    expect(eyesRadius(wooded, open, false)).toBe(3);
    expect(eyesRadius(wooded, { ...open, x: 80 }, false)).toBe(6);
    // A cone 200 m high at the middle of the sheet, falling 10 m for each unit: 100 m above the ring 10 units out.
    const cols = 41;
    const heights = Array.from({ length: cols * cols }, (_, i) => Math.max(0, 200 - 10 * Math.hypot(((i % cols) / 40) * 100 - 50, (Math.floor(i / cols) / 40) * 100 - 50)));
    const hilly = { ...flat, elevation: { cols, rows: cols, heights, caveat: "c", spots: [] } };
    expect(eyesRadius(hilly, open, false)).toBe(10); // 6 + 100/25, the most the height gives
    expect(eyesRadius(hilly, { ...open, x: 55 }, false)).toBeGreaterThan(6);
    expect(eyesRadius(hilly, { ...open, x: 55 }, false)).toBeLessThan(10);
    expect(eyesRadius(hilly, { ...open, x: 90 }, false)).toBe(6); // low ground takes nothing off
    expect(eyesRadius(hilly, { ...open, kind: "wood" }, false)).toBe(3);
  });

  it("lists his own place, his detached units and fresh reports of units", () => {
    const w = makeWorld();
    expect(buildPlayerView(w).sight).toEqual([
      { x: 40, y: 50, radius: 3, kind: "eyes", ageHours: 0, source: "own eyes" }, // he stands in a wood
      { x: 30, y: 30, radius: 6, kind: "own", ageHours: 0, source: "Hill Picket" }, // all mounted, watching
      { x: 70, y: 50, radius: 2.5, kind: "report", ageHours: 3, source: "scouts on the hill" },
    ]);
    // After a turn the picket is known by its return, and the patch carries that report's age.
    const later = resolveTurn(w, order, plan({ elapsedMinutes: 90 }), 1).world;
    const own = buildPlayerView(later).sight.find((s) => s.kind === "own")!;
    expect(own).toMatchObject({ x: 30, y: 30, radius: 6 });
    // A formed body of foot that is not on watch sees less far than scouts.
    const foot = makeWorld();
    Object.assign(foot.units.find((u) => u.id === "picket")!, { posture: "camped", composition: [{ arm: "infantry", men: 200, guns: 0 }] });
    expect(buildPlayerView(foot).sight.find((s) => s.kind === "own")!.radius).toBe(4);
  });

  it("drops a report that is stale, lost or only inferred, and reports about his own units", () => {
    const reports = (x: World) => buildPlayerView(x).sight.filter((s) => s.kind === "report");
    const stale = makeWorld();
    stale.now = "1811-03-27T19:00";
    expect(reports(stale)).toEqual([]);
    expect(buildPlayerView(stale).sight[0]).toMatchObject({ kind: "eyes", radius: 1.5 }); // after sunset
    const lost = makeWorld();
    lost.beliefs[0]!.state = "lost";
    expect(reports(lost)).toEqual([]);
    const inferred = makeWorld();
    inferred.beliefs[0]!.basis = "inferred";
    expect(reports(inferred)).toEqual([]);
    const own = resolveTurn(makeWorld(), order, plan({ elapsedMinutes: 30 }), 1).world;
    expect(own.beliefs.some((b) => b.id.startsWith("return:picket"))).toBe(true);
    expect(reports(own)).toHaveLength(1);
  });
});

describe("the wider pictures in the view", () => {
  it("passes both sheets through, and takes a tied force's doubt from his beliefs", () => {
    const w = wide();
    const v = buildPlayerView(w);
    expect(() => PlayerView.parse(v)).not.toThrow();
    expect(v.strategic).toEqual(w.strategic);
    expect({ ...v.theatre!, forces: [] }).toEqual({ ...w.theatre!, forces: [] });
    const f = (id: string, x = v) => x.theatre!.forces.find((t) => t.id === id)!;
    // Untied: untouched.
    expect(f("tf-south")).toEqual(w.theatre!.forces[1]);
    // Tied to a unit he has a report of: the report's confidence, age, source and estimate.
    expect(f("tf-enemy")).toMatchObject({ certainty: "probable", asOfText: "reported 3 hours ago by scouts on the hill", strengthText: "about 9,500", lon: -7, lat: 40.3, tacticalUnitIds: ["enemy1"] });
    // Tied to his own unit under his eye.
    expect(f("tf-own")).toMatchObject({ certainty: "certain", asOfText: "under his own eye now", strengthText: "430 rifles, 590 horse, 60 gunners, 4 guns" });

    // The weakest of several beliefs sets the certainty; the freshest sets the age; no estimate keeps the sheet's own words.
    w.theatre!.forces[0]!.tacticalUnitIds = ["enemy1", "enemy2"];
    w.beliefs.push({ id: "b9", holder: "hero", subject: { kind: "unit", id: "enemy2" }, statement: "Horsemen on the far bank.", placeId: "town", confidence: "guess", basis: "saw", source: "own eyes", observedAt: "1811-03-27T14:40", learnedAt: "1811-03-27T14:40", staleAfterHours: 4, state: "current" });
    expect(f("tf-enemy", buildPlayerView(w))).toMatchObject({ certainty: "guess", asOfText: "seen 20 minutes ago with his own eyes", strengthText: "about 11,000" });
    // Stale and lost are said.
    w.beliefs.pop();
    w.now = "1811-03-27T20:00";
    expect(f("tf-enemy", buildPlayerView(w)).asOfText).toBe("reported 8 hours ago by scouts on the hill, now stale");
    w.beliefs[0]!.state = "lost";
    expect(f("tf-enemy", buildPlayerView(w)).asOfText).toBe("lost track of; last word 8 hours ago, from scouts on the hill");
    // No belief at all: rumour.
    w.beliefs = w.beliefs.filter((b) => b.subject.id !== "enemy1");
    expect(f("tf-enemy", buildPlayerView(w))).toMatchObject({ certainty: "rumour", asOfText: "no report of his own", strengthText: "about 11,000" });
    // A world with no sheets has none in the view.
    const bare = buildPlayerView(makeWorld());
    expect(bare.theatre).toBeUndefined();
    expect(bare.strategic).toBeUndefined();
  });

  it("does not change when a true enemy unit moves or changes strength", () => {
    const a = wide();
    const b = structuredClone(a);
    const e = b.units.find((u) => u.id === "enemy1")!;
    e.placeId = "ford";
    e.composition = [{ arm: "infantry", men: 300, guns: 0 }];
    e.posture = "routed";
    e.name = "Enemy Corps";
    expect(JSON.stringify(buildPlayerView(b).theatre)).toBe(JSON.stringify(buildPlayerView(a).theatre));
    expect(JSON.stringify(buildPlayerView(b).theatre)).not.toContain("9800");
  });

  it("two worlds alike in what he can know give byte-identical views, sight and both sheets included", () => {
    const a = resolveTurn(wide(), order, plan({ elapsedMinutes: 30 }), 1).world;
    const b: World = structuredClone(a);
    const unit = (id: string) => b.units.find((u) => u.id === id)!;
    Object.assign(unit("enemy1"), { placeId: "ford", posture: "marching", intent: "retreat at once", believes: ["the wood is full"], composition: [{ arm: "infantry", men: 4000, guns: 2 }] });
    unit("enemy2").placeId = "hill";
    unit("army").placeId = "bridge";
    Object.assign(unit("picket"), { placeId: "moor", posture: "routed", fatigue: 3, composition: [{ arm: "infantry", men: 3, guns: 0 }] });
    b.units.push({ id: "enemy3", name: "Third Column", side: "french", playerCommand: false, composition: [{ arm: "horse", men: 500, guns: 0 }], placeId: "wood", posture: "watching", fatigue: 0, ammoPct: 100, foodDays: 3, believes: [] });
    b.people.find((p) => p.id === "foe")!.placeId = "ford";
    b.people.find((p) => p.id === "spy")!.placeId = "hill";
    b.facts.push({ id: "f9", statement: "New hidden truth.", status: "fixed", leakMarkers: ["marmot burrow"] });
    b.hiddenBackground = "All different.";
    b.beliefs.find((x) => x.id === "b2")!.placeId = "wood";
    b.places.find((p) => p.id === "secret")!.x = 5;
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    const [va, vb] = [buildPlayerView(a), buildPlayerView(b)];
    expect(JSON.stringify(vb)).toBe(JSON.stringify(va));
    expect(va.sight.map((s) => s.kind)).toEqual(["eyes", "own", "report"]);
    expect(va.theatre!.forces).toHaveLength(3);
    expect(va.strategic!.divergences).toHaveLength(2);
    // The picket's patch is where he last heard of it, not where it truly is.
    expect(vb.sight.find((s) => s.kind === "own")).toMatchObject({ x: 30, y: 30, radius: 6 });
  });
});

describe("the four effects on the wider pictures", () => {
  const always = (...effects: EffectInput[]) => plan({ always: effects, elapsedMinutes: 60 });
  const newForce: EffectInput = { type: "update_theatre_force", forceId: "tf-new", name: "The Relief Column", side: "allied", strengthText: "about 6,000", lon: -8, lat: 39, stance: "advancing", heading: [[-7.5, 39.5]], note: "Marching north to join." };
  const d2 = { id: "d2", when: "March 1808", sortDate: "1808-03-01T00:00", topic: "The second change", otl: "X happened.", ittl: "Y happened.", basis: "played" as const };

  it("update_theatre_force: edits by id, adds a new id, removes", () => {
    const w = wide();
    const r = resolveTurn(w, order, always({ type: "update_theatre_force", forceId: "tf-south", stance: "retreating", lon: -5.8, strengthText: "about 18,000", note: "Has raised the siege." }, newForce, { type: "update_theatre_force", forceId: "tf-own", remove: true }), 1);
    const t = r.world.theatre!;
    expect(t.asOf).toBe("1811-03-27T16:00");
    expect(t.forces.map((f) => f.id)).toEqual(["tf-enemy", "tf-south", "tf-new"]);
    expect(t.forces[1]).toMatchObject({ stance: "retreating", lon: -5.8, lat: 37.5, strengthText: "about 18,000", note: "Has raised the siege.", name: "The Southern Army", certainty: "probable" });
    expect(t.forces[2]).toMatchObject({ name: "The Relief Column", tacticalUnitIds: [], certainty: "probable", heading: [[-7.5, 39.5]] });
    expect(r.digest.lines).toEqual([
      "The wider picture: The Southern Army: strength now about 18,000; it has moved on the sheet; now retreating. Has raised the siege.",
      "The wider picture: The Relief Column (about 6,000) is now on the operational sheet, advancing. Marching north to join.",
      "The wider picture: The Light Brigade is taken off the operational sheet.",
    ]);
    expect(r.events.map((e) => e.type).filter((x) => x.startsWith("theatre"))).toEqual(["theatre_force_updated", "theatre_force_added", "theatre_force_removed"]);
    expect(w.theatre!.forces).toHaveLength(3); // the input is untouched
    // Restating what is already so changes nothing and says nothing.
    const same = resolveTurn(w, order, always({ type: "update_theatre_force", forceId: "tf-south", stance: "besieging" }), 1);
    expect(same.digest.lines).toEqual([]);
    expect(same.world.theatre!.asOf).toBe("1811-03-26T08:00");
  });

  it("update_theatre_force: refuses a new force without its fields, an unknown removal, and places off the sheet", () => {
    const w = wide();
    expect(validatePlan(w, always({ type: "update_theatre_force", forceId: "tf-x", name: "Nameless", stance: "holding" })).join("\n")).toContain('a new force needs side, strengthText, lon, lat, note');
    expect(validatePlan(w, always({ type: "update_theatre_force", forceId: "tf-x", remove: true })).join("\n")).toContain('unknown theatre force "tf-x"');
    expect(validatePlan(w, always({ type: "update_theatre_force", forceId: "tf-south", lon: 3 })).join("\n")).toContain("is outside the operational sheet");
    expect(validatePlan(w, always({ type: "update_theatre_force", forceId: "tf-south", lat: 50 })).join("\n")).toContain("is outside the operational sheet");
    expect(validatePlan(w, always({ type: "update_theatre_force", forceId: "tf-south", heading: [[-6, 38], [-6, 45]] })).join("\n")).toContain("heading point 2 (-6, 45) is outside the operational sheet");
    expect(validatePlan(w, always({ ...newForce, lon: -11 } as EffectInput)).join("\n")).toContain("is outside the operational sheet");
    expect(validatePlan(w, always(newForce))).toEqual([]);
  });

  it("set_theatre_place: changes who holds a place on the operational sheet", () => {
    const w = wide();
    const r = resolveTurn(w, order, always({ type: "set_theatre_place", placeId: "tp-fort", held: "contested", note: "Invested on the 27th." }), 1);
    expect(r.world.theatre!.places[0]).toMatchObject({ held: "contested", note: "Invested on the 27th." });
    expect(r.world.theatre!.asOf).toBe("1811-03-27T16:00");
    expect(r.digest.lines).toEqual(["The wider picture: Greywall is now contested. Invested on the 27th."]);
    expect(r.events.some((e) => e.type === "theatre_place_set")).toBe(true);
    // A place of the tactical sketch is not a place of the operational sheet.
    expect(validatePlan(w, always({ type: "set_theatre_place", placeId: "town", held: "allied" })).join("\n")).toContain('unknown theatre place "town"');
  });

  it("update_strategic: replaces fronts and politics by id, or adds them", () => {
    const w = wide();
    const r = resolveTurn(w, order, always({
      type: "update_strategic",
      headline: "The frontier fortress is invested.",
      fronts: [{ id: "north", name: "The northern frontier", situation: "The fortress is shut in.", tide: "allied" }, { id: "south", name: "The south", situation: "Quiet.", tide: "quiet" }],
      politics: [{ id: "home", place: "The capital", title: "The ministry survives", text: "By nine votes." }],
      watch: ["The relief of the fortress."],
    }), 1);
    const s = r.world.strategic!;
    expect(s.asOf).toBe("1811-03-27T16:00");
    expect(s.headline).toBe("The frontier fortress is invested.");
    expect(s.summary).toBe("The invasion has failed.");
    expect(s.fronts.map((f) => [f.id, f.situation])).toEqual([["north", "The fortress is shut in."], ["south", "Quiet."]]);
    expect(s.politics).toEqual([{ id: "home", place: "The capital", title: "The ministry survives", text: "By nine votes." }]);
    expect(s.watch).toEqual(["The relief of the fortress."]);
    expect(r.digest.lines).toEqual([
      "The wider picture: The frontier fortress is invested.",
      "The wider picture: The northern frontier: The fortress is shut in.",
      "The wider picture: The south: Quiet.",
      "The wider picture: The capital: The ministry survives",
      "The wider picture: The list of what to watch is revised.",
    ]);
    expect(r.events.filter((e) => e.type === "strategic_updated")).toHaveLength(1);
    // Nothing new: no line, no event, and the date of the sheet stands.
    const same = resolveTurn(w, order, always({ type: "update_strategic", headline: w.strategic!.headline, watch: w.strategic!.watch, fronts: w.strategic!.fronts }), 1);
    expect(same.digest.lines).toEqual([]);
    expect(same.events.some((e) => e.type === "strategic_updated")).toBe(false);
    expect(same.world.strategic!.asOf).toBe("1811-03-26T08:00");
  });

  it("note_divergence: adds in date order, replaces by id, and refuses a date after the turn", () => {
    const w = wide();
    const r = resolveTurn(w, order, always({ type: "note_divergence", divergence: d2 }, { type: "note_divergence", divergence: { ...w.strategic!.divergences[0]!, ittl: "It went a third way." } }), 1);
    expect(r.world.strategic!.divergences.map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
    expect(r.world.strategic!.divergences[0]!.ittl).toBe("It went a third way.");
    expect(r.world.strategic!.asOf).toBe("1811-03-27T16:00");
    expect(r.digest.lines).toEqual([
      "The wider picture: a difference from real history is noted: The second change (March 1808).",
      "The wider picture: a difference from real history is corrected: The first change (1806).",
    ]);
    expect(r.events.filter((e) => e.type === "divergence_noted")).toHaveLength(2);
    // The turn ends at 16:00. A divergence dated then is allowed; one dated a minute later is not.
    expect(validatePlan(w, always({ type: "note_divergence", divergence: { ...d2, sortDate: "1811-03-27T16:00" } }))).toEqual([]);
    expect(validatePlan(w, always({ type: "note_divergence", divergence: { ...d2, sortDate: "1811-03-27T16:01" } })).join("\n")).toContain("after the end of this turn (1811-03-27T16:00)");
    expect(validatePlan(w, always({ type: "note_divergence", divergence: { ...d2, otl: " " } })).join("\n")).toContain('needs "otl"');
  });

  it("refuses all four when the world has no such sheet", () => {
    const w = makeWorld();
    const said = (e: EffectInput) => validatePlan(w, always(e)).join("\n");
    expect(said(newForce)).toContain("has no operational sheet");
    expect(said({ type: "set_theatre_place", placeId: "tp-fort", held: "allied" })).toContain("has no operational sheet");
    expect(said({ type: "update_strategic", headline: "News." })).toContain("has no strategic sheet");
    expect(said({ type: "note_divergence", divergence: d2 })).toContain("has no strategic sheet");
    expect(() => resolveTurn(w, order, always(newForce), 1)).toThrow(/no operational sheet/);
  });

  it("refuses all four inside a sealed check, whichever way it falls", () => {
    const w = wide();
    const effects: EffectInput[] = [
      { type: "update_theatre_force", forceId: "tf-south", stance: "retreating" },
      { type: "update_theatre_force", forceId: "tf-south", stance: "besieging" }, // even one that changes nothing
      { type: "set_theatre_place", placeId: "tp-fort", held: "allied" },
      { type: "update_strategic", headline: "News." },
      { type: "note_divergence", divergence: d2 },
    ];
    for (const e of effects) {
      for (const side of ["onPass", "onFail"] as const) {
        const p = plan({ checks: [check({ id: "s", visibility: "sealed", passLine: undefined, failLine: undefined, [side]: [e] })] });
        const errs = validatePlan(w, p).join("\n");
        expect(errs, `${e.type} ${side}`).toContain("the operational and strategic sheets are shown to Charles Test");
        expect(errs).toContain("a sealed check must not carry anything Charles Test would see");
      }
      expect(validatePlan(w, plan({ checks: [check({ id: "o", onPass: [e] })] }))).toEqual([]);
    }
  });

  it("leak-checks every text field of all four", () => {
    const w = wide();
    const leaky: EffectInput[] = [
      { ...newForce, note: "It means to burn the mill." } as EffectInput,
      { ...newForce, name: "The burn the mill column" } as EffectInput,
      { ...newForce, strengthText: "enough to burn the mill" } as EffectInput,
      { ...newForce, commander: "General Burn The Mill" } as EffectInput,
      { type: "set_theatre_place", placeId: "tp-fort", held: "french", note: "The ford floods at night." },
      { type: "update_strategic", headline: "They will burn the mill." },
      { type: "update_strategic", summary: "PANGOLIN is afoot." },
      { type: "update_strategic", watch: ["Whether the ford floods at night."] },
      { type: "update_strategic", fronts: [{ id: "north", name: "North", situation: "Orders to burn the mill.", tide: "even" }] },
      { type: "update_strategic", politics: [{ id: "home", place: "The capital", title: "Calm", text: "Talk of pangolin." }] },
      { type: "note_divergence", divergence: { ...d2, ittl: "The patrol came to burn the mill." } },
      { type: "note_divergence", divergence: { ...d2, consequence: "The ford floods at night." } },
      { type: "note_divergence", divergence: { ...d2, topic: "Pangolin" } },
    ];
    for (const e of leaky) expect(validatePlan(w, always(e)).join("\n"), JSON.stringify(e)).toContain("the wider pictures are shown to Charles Test, and this gives away something hidden");
    // A marker the same plan sets is guarded too; a fact he has learned is not.
    const fresh = plan({ fixFacts: [{ statement: "The relief column is a ruse.", leakMarkers: ["column is a ruse"] }], always: [{ ...newForce, note: "They say the column is a ruse." } as EffectInput] });
    expect(validatePlan(w, fresh).join("\n")).toContain('"column is a ruse"');
    expect(validatePlan(w, always({ type: "update_strategic", headline: "The convoy has sailed." }))).toEqual([]);
    // What reaches the sheets and the digest never trips the leak check.
    const r = resolveTurn(w, order, always(newForce, { type: "update_strategic", headline: "The convoy has sailed." }, { type: "note_divergence", divergence: d2 }), 1);
    expect(leakCheck(r.world, JSON.stringify([buildPlayerView(r.world).theatre, buildPlayerView(r.world).strategic, r.digest]))).toEqual([]);
  });

  it("files changes to the wider pictures in the player's record of the turn", () => {
    const w = wide();
    const p = always(
      { type: "observe", subject: { kind: "place", id: "town" }, statement: "Dust rises over Eastby.", placeId: "town", confidence: "certain", basis: "saw", source: "own eyes" },
      { type: "set_theatre_place", placeId: "tp-fort", held: "contested" },
      { type: "note_divergence", divergence: d2 },
    );
    const res = resolveTurn(w, order, p, 1);
    const sit = { headline: "Quiet", recap: "r", scene: "s", knows: [], suspects: [], unknown: [], options: ["A", "B", "C"].map((key) => ({ key: key as "A", title: "t", plan: "p", gain: "g", risk: "r" })) };
    const turn: Turn = { id: "turn-4", seq: 4, state: "rolled", startedAt: w.now, situation: sit, order, plan: p, seed: 1, rolls: res.rolls, digest: res.digest, qa: [] };
    const { player, hidden } = chronicleEntries(turn, w, res);
    expect(player.text).toContain("What he saw and heard:\n- Dust rises over Eastby. (own eyes)");
    expect(player.text).toContain("News of the wider war (the operational and strategic sheets changed):\n- Greywall is now contested.\n- A difference from real history is noted: The second change (March 1808).");
    expect(player.text).not.toContain("- The wider picture:");
    expect(hidden.text).toContain("theatre_place_set");
    expect(hidden.text).toContain("divergence_noted");
    // A quiet turn has no such heading.
    const quiet = resolveTurn(w, order, plan(), 1);
    expect(chronicleEntries({ ...turn, plan: plan(), digest: quiet.digest }, w, quiet).player.text).not.toContain("News of the wider war");
  });
});
