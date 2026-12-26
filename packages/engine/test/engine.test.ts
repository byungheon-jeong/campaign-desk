import { describe, expect, it } from "vitest";
import { PlayerDigest, PlayerView, TurnState } from "@desk/contracts";
import type { Turn, World } from "@desk/contracts";
import { addMinutes, buildPlayerView, canTransition, formatGameTime, leakCheck, oddsFor, publicRolls, resolveTurn, toPublicTurn, totalMen, validatePlan } from "../src/index.ts";
import { HIDDEN_WORDS, check, makeWorld, order, plan, type EffectInput } from "./fixture.ts";

const lower = (x: unknown) => JSON.stringify(x).toLowerCase();
const noHidden = (x: unknown) => {
  const t = lower(x);
  for (const w of HIDDEN_WORDS) expect(t, `hidden word "${w}"`).not.toContain(w.toLowerCase());
};

describe("time", () => {
  it("formats game time in plain English", () => {
    expect(formatGameTime("1811-03-27T15:00")).toBe("Wednesday 27 March 1811, 3 pm");
    expect(formatGameTime("1811-03-27T09:30")).toBe("Wednesday 27 March 1811, 9.30 am");
    expect(formatGameTime("1811-03-28T12:00")).toBe("Thursday 28 March 1811, 12 noon");
  });
  it("adds minutes across days and months", () => {
    expect(addMinutes("1811-03-27T15:00", 90)).toBe("1811-03-27T16:30");
    expect(addMinutes("1811-03-31T23:30", 45)).toBe("1811-04-01T00:15");
    expect(addMinutes("1811-03-27T15:00", -60)).toBe("1811-03-27T14:00");
  });
});

describe("odds and state machine", () => {
  it("clamps odds to 5..95", () => {
    expect(oddsFor(check({ id: "a", base: 85, factors: [{ label: "x", mod: 15 }, { label: "y", mod: 10 }] }) as never)).toBe(95);
    expect(oddsFor(check({ id: "a", base: 25, factors: [{ label: "x", mod: -15 }, { label: "y", mod: -15 }] }) as never)).toBe(5);
    expect(oddsFor(check({ id: "a", base: 55, factors: [{ label: "x", mod: 10 }, { label: "y", mod: -5 }] }) as never)).toBe(60);
  });

  it("allows no roll before commit", () => {
    const states = TurnState.options;
    // The only way into "rolled" is from "planned"; the only way into "planned" is from "committed";
    // the only way into "committed" is from "drafted".
    for (const s of states) {
      expect(canTransition(s, "rolled")).toBe(s === "planned");
      expect(canTransition(s, "planned")).toBe(s === "committed");
      expect(canTransition(s, "committed")).toBe(s === "drafted");
    }
    // So nothing reachable without passing through "committed" can ever reach "rolled".
    const reach = new Set(["situation"]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const a of [...reach]) for (const b of states) if (b !== "committed" && canTransition(a as never, b) && !reach.has(b)) (reach.add(b), (grew = true));
    }
    expect([...reach].sort()).toEqual(["drafted", "situation"]);
    expect(canTransition("drafted", "situation")).toBe(true);
    expect(canTransition("drafted", "drafted")).toBe(true);
    expect(canTransition("situation", "drafted")).toBe(true);
    expect(canTransition("rolled", "narrated")).toBe(true);
    expect(canTransition("rolled", "rolled")).toBe(false);
    expect(canTransition("rolled", "planned")).toBe(false);
    expect(canTransition("narrated", "situation")).toBe(false);
  });

  it("strips the plan, seed and rolls from the public turn", () => {
    const w = makeWorld();
    const p = plan({ checks: [check({ id: "c", visibility: "sealed", name: "SEALED-NAME" })] });
    const r = resolveTurn(w, order, p, 5);
    const turn: Turn = {
      id: "t1", seq: 1, state: "rolled", startedAt: w.now,
      situation: { headline: "h", recap: "r", scene: "s", knows: [], suspects: [], unknown: [], options: [{ key: "A", title: "t", plan: "p", gain: "g", risk: "r" }, { key: "B", title: "t", plan: "p", gain: "g", risk: "r" }, { key: "C", title: "t", plan: "p", gain: "g", risk: "r" }] },
      order, plan: p, seed: 5, rolls: r.rolls, digest: r.digest, qa: [],
    };
    const pub = toPublicTurn(turn);
    expect(pub).not.toHaveProperty("plan");
    expect(pub).not.toHaveProperty("seed");
    expect(pub).not.toHaveProperty("rolls");
    expect(JSON.stringify(pub)).not.toContain("SEALED-NAME");
    expect(turn.plan).toBeDefined();
  });
});

describe("buildPlayerView", () => {
  it("matches the schema and shows only what he knows", () => {
    const w = makeWorld();
    const v = buildPlayerView(w);
    expect(() => PlayerView.parse(v)).not.toThrow();
    expect(v.nowText).toBe("Wednesday 27 March 1811, 3 pm");
    expect(v.hoursOfDaylightLeft).toBe(3.5);
    expect(v.character.placeName).toBe("Oak Wood");
    expect(v.ownForce.map((u) => u.id)).toEqual(["bde", "picket"]);
    const bde = v.ownForce[0]!;
    expect(bde.underEye).toBe(true);
    expect(bde.totalMen).toBe(1080);
    expect(bde.guns).toBe(4);
    expect(v.ownForce[1]!.underEye).toBe(false);
    expect(v.beliefs.map((b) => b.id)).toEqual(["b1", "b3"]);
    expect(v.beliefs[0]).toMatchObject({ ageHours: 3, stale: false, placeName: "Eastby" });
    expect(v.beliefs[0]).not.toHaveProperty("holder");
    expect(v.places.map((p) => p.id)).not.toContain("secret");
    expect(v.routes.map((r) => r.id)).not.toContain("town-secret");
    expect(v.people.map((p) => p.id)).not.toContain("spy");
    expect(v.letters.map((l) => l.id)).toEqual(["l2"]);
    noHidden(v);
    // No enemy unit record reaches the view: true strength 9,800 appears nowhere.
    expect(lower(v)).not.toContain("9800");
    expect(lower(v)).not.toContain('"intent":"');
  });

  it("draws markers by kind", () => {
    const w = makeWorld();
    let v = buildPlayerView(w);
    const kinds = () => Object.fromEntries(v.markers.map((m) => [m.id, m.kind]));
    expect(kinds()).toEqual({ "own:bde": "own", "own:picket": "own_detached", "belief:b1": "reported" });
    expect(v.markers.find((m) => m.id === "own:bde")!.strengthText).toBe("430 rifles, 590 horse, 60 gunners, 4 guns");
    expect(v.markers.find((m) => m.id === "belief:b1")!.strengthText).toBe("about 9,500");

    w.beliefs[0]!.basis = "saw";
    w.beliefs[0]!.observedAt = "1811-03-27T14:30";
    v = buildPlayerView(w);
    expect(kinds()["belief:b1"]).toBe("seen");

    w.now = "1811-03-27T22:00";
    v = buildPlayerView(w);
    const m1 = v.markers.find((m) => m.id === "belief:b1")!;
    expect(m1.kind).toBe("stale");
    w.now = "1811-03-28T02:00";
    const m2 = buildPlayerView(w).markers.find((m) => m.id === "belief:b1")!;
    expect(m2.driftRadius).toBeGreaterThan(m1.driftRadius);

    w.beliefs[0]!.state = "lost";
    expect(buildPlayerView(w).markers.find((m) => m.id === "belief:b1")!.kind).toBe("lost");
  });

  it("is byte-identical for two worlds that differ only in hidden truth", () => {
    // One quiet turn first, so the detached picket has a return on file.
    const a = resolveTurn(makeWorld(), order, plan({ elapsedMinutes: 30 }), 1).world;
    const b: World = structuredClone(a);
    const unit = (id: string) => b.units.find((u) => u.id === id)!;
    unit("enemy1").placeId = "ford";
    unit("enemy1").composition = [{ arm: "infantry", men: 4000, guns: 2 }];
    unit("enemy1").intent = "retreat at once";
    unit("enemy1").believes = ["the British are in the wood"];
    unit("enemy1").posture = "marching";
    unit("enemy2").placeId = "hill";
    unit("army").placeId = "bridge";
    unit("army").composition[0]!.men = 12000;
    // His own picket has been cut up out of his sight, and he has not heard.
    unit("picket").composition[0]!.men = 3;
    unit("picket").placeId = "moor";
    unit("picket").posture = "routed";
    unit("picket").fatigue = 3;
    b.units.push({ id: "enemy3", name: "Third Column", side: "french", playerCommand: false, composition: [{ arm: "infantry", men: 5000, guns: 0 }], placeId: "bridge", posture: "marching", fatigue: 0, ammoPct: 100, foodDays: 3, believes: [] });
    b.people.find((p) => p.id === "sub")!.status = "dead";
    b.people.find((p) => p.id === "foe")!.placeId = "ford";
    b.people.find((p) => p.id === "foe")!.status = "wounded";
    b.people.find((p) => p.id === "foe")!.hiddenNote = "something else";
    b.people.find((p) => p.id === "spy")!.placeId = "hill";
    b.people.find((p) => p.id === "chief")!.placeId = "bridge";
    b.facts[0]!.statement = "A different truth.";
    b.facts.push({ id: "f9", statement: "New hidden truth.", status: "fixed", leakMarkers: ["marmot"] });
    b.hiddenBackground = "All different.";
    b.places.find((p) => p.id === "secret")!.x = 5;
    b.routes.find((r) => r.id === "town-secret")!.miles = 99;
    b.letters.find((l) => l.id === "l1")!.body = "Retire at once.";
    b.letters.find((l) => l.id === "l3")!.body = "Another matter.";
    b.beliefs.find((x) => x.id === "b2")!.placeId = "wood";
    b.beliefs.find((x) => x.id === "b0")!.statement = "Changed history.";
    b.version = 17;
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    expect(JSON.stringify(buildPlayerView(b))).toBe(JSON.stringify(buildPlayerView(a)));
    // And the picket still shows as he last knew it.
    const picket = buildPlayerView(b).ownForce.find((u) => u.id === "picket")!;
    expect(picket).toMatchObject({ totalMen: 40, placeId: "hill", posture: "watching", underEye: false });
  });

  it("never shows planted leak markers", () => {
    noHidden(buildPlayerView(makeWorld()));
  });
});

describe("leakCheck", () => {
  it("finds markers of unlearned facts, whatever the case", () => {
    const w = makeWorld();
    expect(leakCheck(w, "They mean to BURN THE MILL tonight, says the pangolin.")).toEqual(["PANGOLIN", "burn the mill"]);
    expect(leakCheck(w, "The convoy is late.")).toEqual([]); // already learned
    expect(leakCheck(w, "All quiet.")).toEqual([]);
  });
});

describe("validatePlan", () => {
  const errs = (always: EffectInput[], over: Parameters<typeof plan>[0] = {}) => validatePlan(makeWorld(), plan({ always, ...over }));

  it("accepts a sound plan", () => {
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "ford" }])).toEqual([]);
  });
  it("rejects unknown ids", () => {
    expect(errs([{ type: "move_unit", unitId: "nobody", toPlaceId: "ford" }]).join()).toMatch(/unknown unit/);
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "nowhere" }]).join()).toMatch(/unknown place/);
    expect(errs([{ type: "set_person", personId: "nobody", status: "wounded" }]).join()).toMatch(/unknown person/);
    expect(errs([{ type: "reveal_route", routeId: "nope" }]).join()).toMatch(/unknown route/);
    expect(errs([{ type: "observe", subject: { kind: "unit", id: "nope" }, statement: "x", confidence: "guess", basis: "told", source: "scouts" }]).join()).toMatch(/unknown unit/);
  });
  it("rejects a unit in two places", () => {
    expect(errs([{ type: "move_unit", unitId: "picket", toPlaceId: "wood" }, { type: "move_unit", unitId: "picket", toPlaceId: "ford" }]).join()).toMatch(/two places/);
    const v = validatePlan(makeWorld(), plan({
      always: [{ type: "move_unit", unitId: "picket", toPlaceId: "wood" }],
      checks: [check({ id: "c1", onPass: [{ type: "move_unit", unitId: "picket", toPlaceId: "ford" }] })],
    }));
    expect(v.join()).toMatch(/two places/);
  });
  it("rejects losses larger than the component", () => {
    expect(errs([{ type: "apply_loss", unitId: "picket", arm: "horse", men: 41, cause: "ambush" }]).join()).toMatch(/cannot lose 41 horse/);
    expect(errs([{ type: "apply_loss", unitId: "picket", arm: "rifles", men: 1, cause: "ambush" }]).join()).toMatch(/cannot lose/);
    expect(errs([{ type: "apply_loss", unitId: "bde", arm: "gunners", men: 0, guns: 5, cause: "ambush" }]).join()).toMatch(/cannot lose 5 guns/);
    expect(errs([{ type: "apply_loss", unitId: "picket", arm: "horse", men: 40, cause: "ambush" }])).toEqual([]);
  });
  it("rejects detachments that take more than exists", () => {
    const d = (men: number, guns = 0): EffectInput => ({ type: "detach", fromUnitId: "bde", newUnitId: "det", name: "Detachment", composition: [{ arm: "gunners", men, guns }], toPlaceId: "wood", posture: "hidden" });
    expect(errs([d(61)]).join()).toMatch(/takes 61 gunners/);
    expect(errs([d(10, 5)]).join()).toMatch(/takes 5 guns/);
    expect(errs([d(30, 2)])).toEqual([]);
    expect(errs([d(30, 2), { ...d(40, 2), newUnitId: "det2" } as EffectInput]).join()).toMatch(/takes 40 gunners/);
  });
  it("rejects movement faster than the routes allow", () => {
    // Guns at 2.5 mph: 6 miles to the bridge needs 144 minutes.
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "bridge" }], { elapsedMinutes: 120 }).join()).toMatch(/cannot cover 6\.0 miles/);
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "bridge" }], { elapsedMinutes: 150 })).toEqual([]);
    // Horse alone at 3.5 mph: 5 miles from the hill in 90 minutes.
    expect(errs([{ type: "move_unit", unitId: "picket", toPlaceId: "wood" }], { elapsedMinutes: 80 }).join()).toMatch(/cannot cover/);
    expect(errs([{ type: "move_unit", unitId: "picket", toPlaceId: "wood" }], { elapsedMinutes: 90 })).toEqual([]);
    // Darkness halves the rate: from 19:00 the same ride needs twice as long.
    const night = makeWorld();
    night.now = "1811-03-27T19:00";
    const ride = (m: number) => validatePlan(night, plan({ elapsedMinutes: m, always: [{ type: "move_unit", unitId: "picket", toPlaceId: "wood" }] }));
    expect(ride(120).join()).toMatch(/cannot cover/);
    expect(ride(175)).toEqual([]);
    // No route at all: cross-country, straight line, a quarter of a mile to the schematic unit.
    // Wood (40,50) to moor (20,60) is about 22.4 units, so about 5.6 miles.
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "moor" }], { elapsedMinutes: 120 }).join()).toMatch(/cannot cover 5\.6 miles/);
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "moor" }], { elapsedMinutes: 140 })).toEqual([]);
  });
  it("refuses guns at a ford that will not take guns", () => {
    const w = makeWorld();
    w.routes = w.routes.filter((r) => r.id !== "bridge-town"); // the ford is the only way over
    const over = validatePlan(w, plan({ elapsedMinutes: 600, always: [{ type: "move_unit", unitId: "bde", toPlaceId: "town" }] }));
    expect(over.join()).toMatch(/no crossing on the way will take its guns/);
    // Horse alone may cross.
    expect(validatePlan(w, plan({ elapsedMinutes: 600, always: [{ type: "move_unit", unitId: "picket", toPlaceId: "town" }] }))).toEqual([]);
    // A detachment without the guns may cross; one with a gun may not.
    const det = (guns: number): EffectInput => ({ type: "detach", fromUnitId: "bde", newUnitId: "det", name: "Detachment", composition: [{ arm: "rifles", men: 100 }, { arm: "gunners", men: guns ? 15 : 0, guns }], toPlaceId: "town", posture: "marching" });
    expect(validatePlan(w, plan({ elapsedMinutes: 600, always: [det(0)] }))).toEqual([]);
    expect(validatePlan(w, plan({ elapsedMinutes: 600, always: [det(1)] })).join()).toMatch(/guns/);
    // Once the ford is found to take guns, the brigade may cross.
    const ok = validatePlan(w, plan({ elapsedMinutes: 600, always: [{ type: "set_crossing", routeId: "ford-town", crossing: { foot: true, horse: true, guns: true } }, { type: "move_unit", unitId: "bde", toPlaceId: "town" }] }));
    expect(ok).toEqual([]);
    // With the bridge standing, the guns must go round by it: 13 miles, not 6.
    expect(errs([{ type: "move_unit", unitId: "bde", toPlaceId: "town" }], { elapsedMinutes: 200 }).join()).toMatch(/cannot cover 13\.0 miles/);
  });
  it("rejects a dead person acting", () => {
    expect(errs([{ type: "send_letter", from: "ghost", to: "hero", summary: "s", body: "b", etaHours: 1 }]).join()).toMatch(/dead/);
    expect(errs([{ type: "set_person", personId: "ghost", placeId: "ford" }]).join()).toMatch(/dead/);
    expect(errs([{ type: "set_person", personId: "ghost", status: "well" }]).join()).toMatch(/dead/);
    expect(errs([{ type: "detach", fromUnitId: "bde", newUnitId: "d", name: "D", composition: [{ arm: "horse", men: 10 }], toPlaceId: "wood", posture: "hidden", commanderId: "ghost" }]).join()).toMatch(/dead/);
  });
  it("rejects an observation with no source", () => {
    expect(errs([{ type: "observe", subject: { kind: "matter" }, statement: "Dust on the road.", confidence: "guess", basis: "saw", source: "  " }]).join()).toMatch(/source/);
  });
  it("rejects more than five checks", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((id) => check({ id }));
    const raw = { ...plan(), checks: six } as never;
    expect(validatePlan(makeWorld(), raw).join()).toMatch(/too many checks/);
  });
  it("rejects open checks without lines", () => {
    const v = validatePlan(makeWorld(), plan({ checks: [check({ id: "a", passLine: undefined }), check({ id: "b", failLine: "" }), check({ id: "s", visibility: "sealed", passLine: undefined, failLine: undefined })] }));
    expect(v).toEqual(['open check "a" has no passLine', 'open check "b" has no failLine']);
  });
  it("rejects onlyIf pointing at a missing or later check", () => {
    const v = validatePlan(makeWorld(), plan({ checks: [check({ id: "a", onlyIf: { checkId: "b", result: "pass" } }), check({ id: "b", onlyIf: { checkId: "zz", result: "fail" } }), check({ id: "c", onlyIf: { checkId: "a", result: "fail" } })] }));
    expect(v).toHaveLength(2);
    expect(v[0]).toMatch(/does not come before/);
    expect(v[1]).toMatch(/does not exist/);
  });
  it("rejects player-facing text that trips the leak check", () => {
    const w = makeWorld();
    expect(validatePlan(w, plan({ stopsBecause: "The pangolin is out." })).join()).toMatch(/stopsBecause/);
    expect(validatePlan(w, plan({ checks: [check({ id: "a", passLine: "They burn the mill." })] })).join()).toMatch(/passLine/);
    expect(validatePlan(w, plan({ checks: [check({ id: "a", failLine: "The ford floods at night." })] })).join()).toMatch(/failLine/);
    expect(validatePlan(w, plan({ checks: [check({ id: "a", name: "Does the PANGOLIN see us" })] })).join()).toMatch(/name/);
    // A sealed check's name is never shown, so it may name hidden things.
    expect(validatePlan(w, plan({ checks: [check({ id: "a", visibility: "sealed", name: "Does the PANGOLIN see us" })] }))).toEqual([]);
  });
});

describe("resolveTurn", () => {
  const busyPlan = () =>
    plan({
      elapsedMinutes: 150,
      fixFacts: [{ factId: "f2", statement: "The ford floods after rain upstream.", leakMarkers: ["rain upstream"] }],
      always: [
        { type: "detach", fromUnitId: "bde", newUnitId: "scouts", name: "Ford Scouts", composition: [{ arm: "horse", men: 30 }], toPlaceId: "ford", posture: "watching", commanderId: "aide" },
        { type: "set_unit", unitId: "enemy1", intent: "QUOKKA again", believes: ["WOMBAT still"] },
      ],
      checks: [
        check({ id: "seen", name: "SEALED-NAME does the PANGOLIN patrol see the scouts", visibility: "sealed", base: 40, factors: [{ label: "SEALED-FACTOR", mod: 13 }],
          onPass: [{ type: "move_unit", unitId: "enemy2", toPlaceId: "town" }], onFail: [{ type: "apply_loss", unitId: "enemy2", arm: "horse", men: 7, cause: "SEALED-CAUSE" }] }),
        check({ id: "count", name: "Counting the camp fires", base: 70, factors: [{ label: "Clear evening", mod: 10 }],
          passLine: "The scouts get a fair count.", failLine: "Smoke hides the camp.",
          onPass: [{ type: "observe", subject: { kind: "unit", id: "enemy1" }, statement: "About nine thousand French at Eastby.", placeId: "town", strength: { low: 8000, best: 9000, high: 10000 }, confidence: "probable", basis: "told", source: "Ford Scouts" }],
          onFail: [{ type: "lose_track", subject: { kind: "unit", id: "enemy1" }, statement: "The scouts cannot say where the French corps now is." }] }),
        check({ id: "after", name: "Following up the count", onlyIf: { checkId: "count", result: "pass" }, base: 55,
          onPass: [{ type: "apply_loss", unitId: "bde", arm: "rifles", men: 3, cause: "a stumble in the dark" }], onFail: [] }),
        check({ id: "hidden2", name: "SEALED-NAME-2", visibility: "sealed", onlyIf: { checkId: "seen", result: "pass" }, base: 25, onPass: [], onFail: [] }),
      ],
    });

  it("gives the same result for the same seed, and does not touch the input", () => {
    const w = makeWorld();
    const before = JSON.stringify(w);
    const a = resolveTurn(w, order, busyPlan(), 42);
    const b = resolveTurn(w, order, busyPlan(), 42);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(w)).toBe(before);
    expect(a.world.now).toBe("1811-03-27T17:30");
    expect(a.world.version).toBe(w.version);
    expect(() => PlayerDigest.parse(a.digest)).not.toThrow();
    const outcomes = new Set<string>();
    for (let s = 0; s < 40; s++) outcomes.add(resolveTurn(w, order, busyPlan(), s).rolls.map((r) => (r.skipped ? "s" : r.pass ? "p" : "f")).join(""));
    expect(outcomes.size).toBeGreaterThan(2);
  });

  it("rolls 1..100, passes at or under the odds, and honours onlyIf", () => {
    const w = makeWorld();
    for (let seed = 0; seed < 200; seed++) {
      const r = resolveTurn(w, order, busyPlan(), seed);
      expect(r.rolls.map((x) => x.checkId)).toEqual(["seen", "count", "after", "hidden2"]);
      const by = Object.fromEntries(r.rolls.map((x) => [x.checkId, x]));
      for (const x of r.rolls) {
        if (x.skipped) continue;
        expect(x.roll).toBeGreaterThanOrEqual(1);
        expect(x.roll).toBeLessThanOrEqual(100);
        expect(x.pass).toBe(x.roll <= x.odds);
      }
      expect(by.seen!.odds).toBe(53);
      expect(by.count!.odds).toBe(80);
      expect(by.after!.skipped).toBe(!by.count!.pass);
      expect(by.hidden2!.skipped).toBe(!by.seen!.pass);
      const rifles = r.world.units.find((u) => u.id === "bde")!.composition.find((c) => c.arm === "rifles")!.men;
      expect(rifles).toBe(by.after!.pass ? 427 : 430);
      const patrol = r.world.units.find((u) => u.id === "enemy2")!;
      expect(patrol.placeId).toBe(by.seen!.pass ? "town" : "secret");
      expect(patrol.composition[0]!.men).toBe(by.seen!.pass ? 120 : 113);
    }
  });

  it("keeps sealed rolls, hidden effects and planted markers out of the digest and public rolls", () => {
    const w = makeWorld();
    for (let seed = 0; seed < 60; seed++) {
      const r = resolveTurn(w, order, busyPlan(), seed);
      const pub = publicRolls(r.rolls);
      expect(pub.sealedCount).toBe(2);
      expect(r.digest.rolls).toEqual(pub);
      for (const x of [pub, r.digest, buildPlayerView(r.world)]) {
        const t = lower(x);
        expect(t).not.toContain("sealed-name");
        expect(t).not.toContain("sealed-factor");
        expect(t).not.toContain("sealed-cause");
        expect(t).not.toContain("rain upstream");
        noHidden(x);
      }
      // The sealed check's odds (53) appear nowhere the player can look.
      expect(pub.open.every((o) => o.checkId !== "seen" && o.checkId !== "hidden2")).toBe(true);
      expect(pub.open.some((o) => o.odds === 53)).toBe(false);
      expect(JSON.stringify(r.digest)).not.toMatch(/"odds":53\b/);
      expect(pub.open[0]).not.toHaveProperty("visibility");
      // Enemy losses and moves out of his sight are not in the lines.
      expect(r.digest.lines.join(" ")).not.toMatch(/Enemy Patrol/);
      // What he could observe is there.
      expect(r.digest.lines.join(" ")).toMatch(/Ford Scouts \(30 horse\) is detached from Light Brigade for Low Ford/);
      const count = r.rolls.find((x) => x.checkId === "count")!;
      expect(r.digest.rolls.open.find((o) => o.checkId === "count")!.line).toBe(count.pass ? "The scouts get a fair count." : "Smoke hides the camp.");
      if (count.pass) expect(r.digest.lines).toContain("About nine thousand French at Eastby. (Ford Scouts)");
      else expect(r.digest.lines).toContain("The scouts cannot say where the French corps now is.");
      if (r.rolls.find((x) => x.checkId === "after")!.pass) expect(r.digest.lines.join(" ")).toMatch(/Light Brigade loses 3 rifles/);
    }
  });

  it("an observation of position supersedes the earlier belief; losing track marks it lost", () => {
    const w = makeWorld();
    const seen = resolveTurn(w, order, plan({ always: [{ type: "observe", subject: { kind: "unit", id: "enemy1" }, statement: "The French are at the ford.", placeId: "ford", confidence: "certain", basis: "saw", source: "own eyes" }] }), 1);
    const old = seen.world.beliefs.find((b) => b.id === "b1")!;
    const fresh = seen.world.beliefs.find((b) => b.statement === "The French are at the ford.")!;
    expect(old.supersededBy).toBe(fresh.id);
    expect(fresh).toMatchObject({ holder: "hero", observedAt: "1811-03-27T17:00", learnedAt: "1811-03-27T17:00" });
    expect(seen.world.beliefs.find((b) => b.id === "b3")!.supersededBy).toBeUndefined();
    const v = buildPlayerView(seen.world);
    expect(v.markers.filter((m) => m.label === "Enemy Corps")).toMatchObject([{ kind: "seen", placeId: "ford" }]);

    const lost = resolveTurn(w, order, plan({ always: [{ type: "lose_track", subject: { kind: "unit", id: "enemy1" }, statement: "We have lost the French corps." }] }), 1);
    expect(buildPlayerView(lost.world).markers.filter((m) => m.label === "Enemy Corps")).toMatchObject([{ kind: "lost", placeId: "town" }]);
  });

  it("delivers a letter only when it is due", () => {
    const w = makeWorld();
    const early = resolveTurn(w, order, plan({ elapsedMinutes: 119 }), 1);
    expect(early.world.letters.find((l) => l.id === "l1")!.status).toBe("in_transit");
    expect(buildPlayerView(early.world).letters.map((l) => l.id)).toEqual(["l2"]);
    expect(early.digest.lines.join(" ")).not.toMatch(/letter/i);
    expect(lower(buildPlayerView(early.world))).not.toContain("hold the wood until relieved");

    const due = resolveTurn(early.world, order, plan({ elapsedMinutes: 1 }), 1);
    expect(due.world.letters.find((l) => l.id === "l1")).toMatchObject({ status: "arrived", arrivedAt: "1811-03-27T17:00" });
    expect(buildPlayerView(due.world).letters.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(due.digest.lines).toContain("A letter arrives from Lord Chief: Orders for the morning.");
    expect(due.events.some((e) => e.type === "letter_arrived")).toBe(true);

    // A letter sent this turn travels for its full time.
    const sent = resolveTurn(w, order, plan({ elapsedMinutes: 60, always: [{ type: "send_letter", from: "chief", to: "hero", summary: "More orders.", body: "Come in.", etaHours: 3 }] }), 1);
    expect(buildPlayerView(sent.world).letters).toHaveLength(1);
    const later = resolveTurn(sent.world, order, plan({ elapsedMinutes: 120 }), 1);
    expect(buildPlayerView(later.world).letters.map((l) => l.summary)).toContain("More orders.");
    // Letters to other people never reach him.
    const other = resolveTurn(w, order, plan({ elapsedMinutes: 600, always: [{ type: "send_letter", from: "foe", to: "chief", summary: "Not for him.", body: "x", etaHours: 1 }] }), 1);
    expect(lower(buildPlayerView(other.world))).not.toContain("not for him");
    expect(lower(other.digest)).not.toContain("not for him");
  });

  it("refuses a plan that fails validation", () => {
    expect(() => resolveTurn(makeWorld(), order, plan({ always: [{ type: "move_unit", unitId: "nobody", toPlaceId: "ford" }] }), 1)).toThrow(/unknown unit/);
  });

  it("shows a detached unit as last known, not as it truly is", () => {
    const w = makeWorld();
    // The picket is hit out of his sight. Nothing tells him.
    const r = resolveTurn(w, order, plan({ elapsedMinutes: 60, always: [{ type: "apply_loss", unitId: "picket", arm: "horse", men: 25, cause: "cut up by lancers" }, { type: "set_unit", unitId: "picket", posture: "routed" }] }), 1);
    expect(r.world.units.find((u) => u.id === "picket")!.composition[0]!.men).toBe(15);
    const p = buildPlayerView(r.world).ownForce.find((u) => u.id === "picket")!;
    expect(p).toMatchObject({ totalMen: 40, posture: "watching", underEye: false, asOf: "1811-03-27T15:00" });
    expect(r.digest.lines).toEqual([]);
    // He rides to the hill and sees for himself.
    const there = resolveTurn(r.world, order, plan({ elapsedMinutes: 120, always: [{ type: "move_player", toPlaceId: "hill" }] }), 1);
    const seenNow = buildPlayerView(there.world);
    expect(seenNow.ownForce.find((u) => u.id === "picket")).toMatchObject({ totalMen: 15, posture: "routed", underEye: true });
    // And the brigade he left behind is now shown as he left it.
    expect(seenNow.ownForce.find((u) => u.id === "bde")).toMatchObject({ totalMen: 1080, underEye: false, placeId: "wood" });
    expect(seenNow.markers.find((m) => m.id === "own:bde")!.kind).toBe("own_detached");
  });
});

describe("conservation of men", () => {
  // A tiny generator of its own, so the plans do not depend on the engine's dice.
  const lcg = (seed: number) => {
    let s = (seed * 2654435761) >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const pick = <T,>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)]!;

  function randomEffects(r: () => number, tag: string): EffectInput[] {
    const units = ["bde", "picket", "army", "enemy1", "enemy2"];
    const places = ["wood", "ford", "town", "hill", "far", "bridge", "moor", "secret"];
    const arms = ["rifles", "horse", "infantry", "gunners"] as const;
    const out: EffectInput[] = [];
    const n = Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const k = r();
      if (k < 0.3) out.push({ type: "apply_loss", unitId: pick(r, units), arm: pick(r, [...arms]), men: Math.floor(r() * 60), guns: r() < 0.2 ? 1 : 0, cause: "fighting" });
      else if (k < 0.55) out.push({ type: "detach", fromUnitId: pick(r, units), newUnitId: `det-${tag}-${i}`, name: `Party ${tag}${i}`, composition: [{ arm: pick(r, [...arms]), men: 1 + Math.floor(r() * 80), guns: r() < 0.2 ? 1 : 0 }], toPlaceId: pick(r, places), posture: "marching" });
      else if (k < 0.75) out.push({ type: "move_unit", unitId: pick(r, units), toPlaceId: pick(r, places) });
      else if (k < 0.85) out.push({ type: "merge", unitId: pick(r, units), intoUnitId: pick(r, units) });
      else if (k < 0.93) out.push({ type: "move_player", toPlaceId: pick(r, places) });
      else out.push({ type: "set_unit", unitId: pick(r, units), fatigue: 2, posture: "resting" });
    }
    return out;
  }

  it("men are only ever lost through recorded losses, over many random plans and seeds", () => {
    let resolved = 0;
    let rejected = 0;
    let lossesSeen = 0;
    let detachesSeen = 0;
    for (let seed = 1; seed <= 250; seed++) {
      const r = lcg(seed);
      let w = makeWorld();
      for (let turn = 0; turn < 3; turn++) {
        let p = plan();
        let valid = false;
        for (let attempt = 0; attempt < 10 && !valid; attempt++) {
        p = plan({
          elapsedMinutes: 60 + Math.floor(r() * 900),
          always: randomEffects(r, `${seed}-${turn}-a`),
          checks: [0, 1, 2].slice(0, Math.floor(r() * 4)).map((i) =>
            check({ id: `c${i}`, visibility: r() < 0.5 ? "open" : "sealed", base: pick(r, [25, 40, 55, 70, 85] as const), onPass: randomEffects(r, `${seed}-${turn}-p${i}`), onFail: randomEffects(r, `${seed}-${turn}-f${i}`), ...(i > 0 && r() < 0.4 ? { onlyIf: { checkId: "c0", result: "pass" as const } } : {}) }),
          ),
        });
        valid = validatePlan(w, p).length === 0;
        if (!valid) rejected++;
        }
        if (!valid) continue;
        const before = { all: totalMen(w), allied: totalMen(w, "allied"), french: totalMen(w, "french") };
        const guns = (x: World) => x.units.reduce((n, u) => n + u.composition.reduce((m, c) => m + c.guns, 0), 0);
        const gunsBefore = guns(w);
        const res = resolveTurn(w, order, p, seed * 31 + turn);
        const losses = res.events.filter((e) => e.type === "loss_applied").map((e) => e.payload as { men: number; guns: number; side: string });
        const lost = (side?: string) => losses.filter((l) => side === undefined || l.side === side).reduce((n, l) => n + l.men, 0);
        expect(totalMen(res.world)).toBe(before.all - lost());
        expect(totalMen(res.world, "allied")).toBe(before.allied - lost("allied"));
        expect(totalMen(res.world, "french")).toBe(before.french - lost("french"));
        expect(totalMen(res.world, "neutral")).toBe(0);
        expect(guns(res.world)).toBe(gunsBefore - losses.reduce((n, l) => n + l.guns, 0));
        for (const u of res.world.units) for (const c of u.composition) expect(c.men).toBeGreaterThanOrEqual(0);
        expect(new Set(res.world.units.map((u) => u.id)).size).toBe(res.world.units.length);
        // The view still builds and still hides what is hidden.
        // The view still builds and still hides what is hidden (the mill is fair game once he has been there).
        const hush = (x: unknown) => {
          const t = lower(x);
          for (const h of HIDDEN_WORDS) if (h !== "Zanzibar" || res.world.places.find((pl) => pl.id === "secret")!.knownToPlayer === false) expect(t, h).not.toContain(h.toLowerCase());
        };
        hush(buildPlayerView(res.world));
        hush(res.digest);
        lossesSeen += losses.length;
        detachesSeen += res.events.filter((e) => e.type === "unit_detached").length;
        resolved++;
        w = res.world;
      }
    }
    expect(resolved).toBeGreaterThan(400);
    expect(rejected).toBeGreaterThan(50);
    expect(lossesSeen).toBeGreaterThan(50);
    expect(detachesSeen).toBeGreaterThan(50);
  }, 60_000);
});
