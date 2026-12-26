import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { World, Situation } from "@desk/contracts";
import {
  openingWorld,
  openingSituation,
  ENEMY_UNITS_KNOWN_TO_CHARLES,
  ENEMY_UNITS_NOT_KNOWN_TO_CHARLES,
  PLAYER_COMMAND_TOTALS,
} from "../src/index";

const world = openingWorld();
const situation = openingSituation();
const notes = readFileSync(fileURLToPath(new URL("../NOTES.md", import.meta.url)), "utf8");

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

/** Every string anywhere inside a value. */
function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

describe("opening position", () => {
  it("parses, and parses again from its own output", () => {
    expect(World.safeParse(world).success).toBe(true);
    expect(Situation.safeParse(situation).success).toBe(true);
    expect(world.now).toBe("1811-03-27T15:00");
    expect(situation.options.map((o) => o.key)).toEqual(["A", "B", "C", "D", "E"]);
    expect(situation.recommendation?.key).toBe("E");
  });

  it("returns a fresh copy each call", () => {
    const a = openingWorld();
    a.units[0]!.placeId = "nowhere";
    expect(openingWorld().units[0]!.placeId).not.toBe("nowhere");
  });

  it("has unique ids", () => {
    for (const list of [world.places, world.routes, world.units, world.people, world.facts, world.beliefs, world.letters]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("puts every unit, person, belief and the player in a real place", () => {
    const placeIds = new Set(world.places.map((p) => p.id));
    for (const u of world.units) expect(placeIds.has(u.placeId), `unit ${u.id}`).toBe(true);
    for (const p of world.people) expect(placeIds.has(p.placeId), `person ${p.id}`).toBe(true);
    for (const b of world.beliefs) if (b.placeId) expect(placeIds.has(b.placeId), `belief ${b.id}`).toBe(true);
    expect(placeIds.has(world.player.placeId)).toBe(true);
    for (const p of world.places) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(100);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(100);
    }
  });

  it("joins every route to real places, and every known place to the map", () => {
    const placeIds = new Set(world.places.map((p) => p.id));
    const touched = new Set<string>();
    for (const r of world.routes) {
      expect(placeIds.has(r.from), `route ${r.id} from`).toBe(true);
      expect(placeIds.has(r.to), `route ${r.id} to`).toBe(true);
      expect(r.miles).toBeGreaterThan(0);
      touched.add(r.from);
      touched.add(r.to);
    }
    for (const p of world.places) if (p.id !== "far-away") expect(touched.has(p.id), `place ${p.id} has a route`).toBe(true);
  });

  it("keeps the distances stated in play", () => {
    const miles = (id: string) => world.routes.find((r) => r.id === id)!.miles;
    expect(miles("r-sabugal-wood")).toBe(3); // "Reynier: still at Sabugal, three miles north"
    expect(miles("r-wood-upperford")).toBe(2); // "two miles south of the brigade's wood"
    expect(miles("r-sabugal-junot")).toBe(5); // "five miles south-east of Reynier"
    expect(miles("r-edge-wood")).toBeCloseTo(0.25, 1); // 400 yards
    const upper = world.routes.find((r) => r.id === "r-upperford-barn")!.crossing!;
    expect([upper.foot, upper.horse, upper.guns]).toEqual([true, true, false]);
    const horse = world.routes.find((r) => r.id === "r-horseford-barn")!.crossing!;
    expect([horse.foot, horse.horse, horse.guns]).toEqual([false, true, false]);
  });

  it("puts Sabugal and the fords on the river", () => {
    const pts = world.map.rivers.find((r) => r.id === "coa")!.points;
    for (const id of ["sabugal", "horse-ford", "upper-ford", "rapoula"]) {
      const p = world.places.find((x) => x.id === id)!;
      expect(pts.some(([x, y]) => x === p.x && y === p.y), id).toBe(true);
    }
  });

  it("links commanders, people and units", () => {
    const personIds = new Set(world.people.map((p) => p.id));
    const unitIds = new Set(world.units.map((u) => u.id));
    for (const u of world.units) if (u.commanderId) expect(personIds.has(u.commanderId), u.id).toBe(true);
    for (const p of world.people) if (p.unitId) expect(unitIds.has(p.unitId), p.id).toBe(true);
    expect(personIds.has(world.player.personId)).toBe(true);
    expect(personIds.has(world.intent.from)).toBe(true);
    for (const l of world.letters) {
      expect(personIds.has(l.from) && personIds.has(l.to), l.id).toBe(true);
    }
  });

  it("has player command totals that match NOTES.md", () => {
    const own = world.units.filter((u) => u.playerCommand);
    const men = (arm?: string, placeId?: string) =>
      sum(own.filter((u) => !placeId || u.placeId === placeId).flatMap((u) => u.composition.filter((c) => !arm || c.arm === arm).map((c) => c.men)));
    const guns = sum(own.flatMap((u) => u.composition.map((c) => c.guns)));
    const t = PLAYER_COMMAND_TOTALS;
    expect(men()).toBe(t.men);
    expect(guns).toBe(t.guns);
    expect(men("rifles")).toBe(t.rifles);
    expect(men("horse")).toBe(t.horse);
    expect(men("gunners")).toBe(t.gunners);
    expect(men(undefined, "oak-wood")).toBe(t.inTheWood);
    expect(men(undefined, "ridge")).toBe(t.onTheRidge);
    // The same figures, as written in the notes.
    const line = notes.split("\n").find((l) => l.startsWith("TOTALS:"));
    expect(line, "NOTES.md has a TOTALS line").toBeDefined();
    const inNotes = Object.fromEntries([...line!.matchAll(/(\w+)=(\d+)/g)].map((m) => [m[1], Number(m[2])]));
    expect(inNotes).toEqual({ ...t });
    // Sánchez is an ally, not under command, and is separate.
    const sanchez = world.units.find((u) => u.id === "sanchez-lancers")!;
    expect(sanchez.playerCommand).toBe(false);
    expect(sum(sanchez.composition.map((c) => c.men))).toBe(480);
  });

  it("keeps the French totals as played", () => {
    const men = (id: string) => sum(world.units.find((u) => u.id === id)!.composition.map((c) => c.men));
    expect(men("reynier") + men("french-patrol")).toBe(9500);
    expect(men("junot")).toBe(7000);
    expect(men("ney")).toBe(13000);
    expect(men("french-reserve")).toBe(4200);
    expect(men("drouet")).toBe(12700);
    expect(men("wellington-advance") + men("wellington-main")).toBe(38000);
    for (const u of world.units.filter((x) => x.side === "french")) {
      expect(u.intent, `${u.id} intent`).toBeTruthy();
      expect(u.believes.length, `${u.id} believes`).toBeGreaterThan(0);
    }
  });

  it("gives Charles a placed belief for each enemy unit he knows of, and none for the rest", () => {
    const french = world.units.filter((u) => u.side === "french").map((u) => u.id).sort();
    expect([...ENEMY_UNITS_KNOWN_TO_CHARLES, ...ENEMY_UNITS_NOT_KNOWN_TO_CHARLES].sort()).toEqual(french);
    const mine = world.beliefs.filter((b) => b.holder === "charles");
    expect(mine.length).toBe(world.beliefs.length);
    for (const id of ENEMY_UNITS_KNOWN_TO_CHARLES) {
      const b = mine.filter((x) => x.subject.kind === "unit" && x.subject.id === id);
      expect(b.length, id).toBeGreaterThan(0);
      expect(b.every((x) => x.placeId && x.strength), id).toBe(true);
      // He believes them where they really are at the opening.
      expect(b[0]!.placeId).toBe(world.units.find((u) => u.id === id)!.placeId);
    }
    for (const id of ENEMY_UNITS_NOT_KNOWN_TO_CHARLES) {
      expect(mine.some((x) => x.subject.id === id), id).toBe(false);
      const place = world.places.find((p) => p.id === world.units.find((u) => u.id === id)!.placeId)!;
      expect(place.knownToPlayer).toBe(false);
      expect(mine.some((x) => x.placeId === place.id)).toBe(false);
    }
    // Nothing is "lost" at the opening: Junot was found again on the 25th.
    expect(mine.some((b) => b.state === "lost")).toBe(false);
    // Beliefs never date from the future, and subjects exist.
    const ids = new Set([...world.units, ...world.people, ...world.places, ...world.routes].map((x) => x.id));
    for (const b of mine) {
      expect(b.observedAt <= world.now && b.learnedAt <= world.now && b.observedAt <= b.learnedAt, b.id).toBe(true);
      if (b.subject.id) expect(ids.has(b.subject.id), b.id).toBe(true);
    }
  });

  it("leaks no hidden marker into anything the player reads", () => {
    const playerText = strings([
      world.beliefs,
      world.background,
      world.intent,
      world.standingOrders,
      world.people.filter((p) => p.knownToPlayer).map((p) => [p.name, p.role, p.note]),
      world.places.filter((p) => p.knownToPlayer).map((p) => [p.name, p.note]),
      world.routes.filter((r) => r.knownToPlayer).map((r) => r.crossing?.note),
      world.letters,
      world.map,
      world.units.filter((u) => u.playerCommand).map((u) => [u.name, u.positionNote]),
      situation,
    ])
      .join("\n")
      .toLowerCase();
    for (const f of world.facts) {
      expect(f.leakMarkers.length, `${f.id} has markers`).toBeGreaterThan(0);
      expect(f.learnedAt).toBeUndefined();
      for (const m of f.leakMarkers) expect(playerText.includes(m.toLowerCase()), `"${m}" (${f.id})`).toBe(false);
    }
    // Hidden places and hidden notes stay out too.
    expect(playerText.includes("masséna's headquarters")).toBe(false);
    for (const p of world.people) if (p.hiddenNote) expect(playerText.includes(p.hiddenNote.toLowerCase())).toBe(false);
  });

  it("uses only leak markers that are distinctive phrases, never names or everyday words", () => {
    // The engine refuses a referee's marker under 12 characters or of one word. Content is held to more:
    // three words, so that no honest sentence about a general or a ford trips over one.
    const everyday = ["near thing", "house rule", "search parties", "order of march", "reported through", "wondering where", "best fed", "full teams", "past fighting"];
    for (const f of world.facts) {
      for (const m of f.leakMarkers) {
        const words = m.trim().split(/\s+/);
        expect(m.trim().length, `"${m}" (${f.id}) length`).toBeGreaterThanOrEqual(15);
        expect(words.length, `"${m}" (${f.id}) words`).toBeGreaterThanOrEqual(3);
        expect(everyday.includes(m.toLowerCase()), `"${m}" (${f.id}) is everyday speech`).toBe(false);
      }
    }
    // Text the game itself must be free to write: what Charles is unsure of, and the options put to him.
    const honest = [...situation.unknown, ...situation.suspects, ...situation.knows, ...situation.options.flatMap((o) => [o.plan, o.gain, o.risk]),
      "It was a near thing.", "Nothing is following them that we can see.", "Nobody knows what Masséna has ordered.", "Bessières is in Spain.",
      "Whether Junot's corps can still fight is anyone's guess.", "Reynier guards the crossing at Sabugal.", "No search parties have come out.", "Marshal Junot has not moved."].join("\n").toLowerCase();
    for (const f of world.facts) for (const m of f.leakMarkers) expect(honest.includes(m.toLowerCase()), `"${m}" (${f.id})`).toBe(false);
  });

  it("states nothing the character could not know, or that will go out of date, as plain truth in notes he reads", () => {
    const notes = [
      ...world.places.filter((p) => p.knownToPlayer).map((p) => p.note ?? ""),
      ...world.people.filter((p) => p.knownToPlayer).map((p) => p.note ?? ""),
      ...world.routes.filter((r) => r.knownToPlayer).map((r) => r.crossing?.note ?? ""),
      ...world.units.filter((u) => u.playerCommand).map((u) => u.positionNote ?? ""),
    ].join("\n");
    // Whether his own men have been seen is the enemy's knowledge, not his.
    expect(notes).not.toMatch(/\bNot seen\./);
    // Hidden facts restated.
    for (const phrase of ["Hungry but in order", "still dangerous", "few sentries"]) expect(notes, phrase).not.toContain(phrase);
    // Where the enemy and his friends are belongs in dated beliefs, which age; a note never ages.
    for (const phrase of ["is camped", "no guard", "is on it", "is near it", "lies between", "Held by", "are up around", "is marching", "waits", "this week", "today"]) expect(notes.toLowerCase(), phrase).not.toContain(phrase.toLowerCase());
    // Strengths of whole corps appear only in beliefs.
    for (const figure of ["9,500", "7,000", "13,000", "12,700", "14,000", "24,000", "38,000"]) expect(notes, figure).not.toContain(figure);
    // And each of those is still something he holds as a belief.
    const held = world.beliefs.map((b) => b.statement).join("\n");
    for (const needle of ["no guard upstream", "9,500", "7,000", "13,000", "12,700", "14,000"]) expect(held, needle).toContain(needle);
  });

  it("has fixed and unset facts, and letters only as play supports", () => {
    expect(world.facts.filter((f) => f.status === "unset").map((f) => f.id).sort()).toEqual(
      ["f-almeida-food", "f-junot-condition", "f-massena-orders-now", "f-patrol-rider", "f-river-tomorrow", "f-why-nobody-moved"].sort(),
    );
    expect(world.letters.every((l) => l.status === "arrived" && l.arrivedAt! <= world.now)).toBe(true);
    expect(world.letters.some((l) => l.from === "harriet" || l.to === "harriet")).toBe(false);
  });
});
