import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MemoryEntry, MapSketch } from "@desk/contracts";
import { openingWorld, storyEntries } from "../src/index";

const world = openingWorld();
const entries = storyEntries();
const notes = readFileSync(fileURLToPath(new URL("../NOTES.md", import.meta.url)), "utf8");
const NOW = world.now; // "1811-03-27T15:00"

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const whole = (e: MemoryEntry) => `${e.title}\n${e.text}\n${e.tags.join(" ")}`;

describe("the story as memory", () => {
  it("parses, and is the same on every call but never the same object", () => {
    expect(entries.length).toBeGreaterThanOrEqual(40);
    expect(entries.length).toBeLessThanOrEqual(80);
    for (const e of entries) expect(MemoryEntry.safeParse(e).success, e.id).toBe(true);
    const again = storyEntries();
    expect(again).toEqual(entries);
    again[0]!.text = "changed";
    again[0]!.tags.push("changed");
    expect(storyEntries()[0]).toEqual(entries[0]);
  });

  it("has unique, stable ids and one fixed createdAt", () => {
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^story-[a-z0-9-]+$/);
    expect(new Set(entries.map((e) => e.createdAt)).size).toBe(1);
    expect(Number.isNaN(Date.parse(entries[0]!.createdAt))).toBe(false);
    expect(new Set(entries.map((e) => e.title)).size).toBe(entries.length);
  });

  it("files every entry as a story for one of the three audiences, in the numbers NOTES.md gives", () => {
    const count = { player: 0, hidden: 0, outside: 0 };
    for (const e of entries) {
      expect(e.kind).toBe("story");
      expect(["player", "hidden", "outside"]).toContain(e.audience);
      count[e.audience] += 1;
    }
    const line = notes.split("\n").find((l) => l.startsWith("STORY:"));
    expect(line, "NOTES.md has a STORY line").toBeDefined();
    const inNotes = Object.fromEntries([...line!.matchAll(/(\w+)=(\d+)/g)].map((m) => [m[1], Number(m[2])]));
    expect(inNotes).toEqual({ ...count, total: entries.length });
  });

  it("keeps entries readable: a plain title, 80 to 300 words, lower-case tags, a well-formed date", () => {
    for (const e of entries) {
      expect(e.title.length, e.id).toBeGreaterThan(5);
      expect(words(e.text), `${e.id} words`).toBeGreaterThanOrEqual(80);
      expect(words(e.text), `${e.id} words`).toBeLessThanOrEqual(300);
      expect(e.tags.length, `${e.id} tags`).toBeGreaterThan(0);
      for (const t of e.tags) expect(t, `${e.id} tag`).toBe(t.toLowerCase().trim());
      expect(new Set(e.tags).size, `${e.id} tags repeat`).toBe(e.tags.length);
      if (e.gameDate) expect(e.gameDate, e.id).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      expect(e.turnSeq).toBeUndefined();
      expect(e.foldedInto).toBeUndefined();
    }
  });

  it("marks spoilers only on outside notes, and says so in the title", () => {
    for (const e of entries.filter((x) => x.spoiler)) {
      expect(e.audience, e.id).toBe("outside");
      expect(e.title.toLowerCase(), e.id).toContain("spoiler");
    }
    expect(entries.some((e) => e.spoiler)).toBe(true);
  });

  it("leaks no hidden marker of any opening fact into a player entry", () => {
    const players = entries.filter((e) => e.audience === "player");
    for (const e of players) {
      const text = whole(e).toLowerCase();
      for (const f of world.facts) for (const m of f.leakMarkers) expect(text.includes(m.toLowerCase()), `"${m}" (${f.id}) in ${e.id}`).toBe(false);
      for (const p of world.people) if (p.hiddenNote) expect(text.includes(p.hiddenNote.toLowerCase()), `${p.id} hidden note in ${e.id}`).toBe(false);
      expect(text.includes("masséna's headquarters"), e.id).toBe(false);
      // The referee's own vocabulary stays out of what the player reads.
      for (const w of ["rolled", "needed 4", "needed 7", "the dice", "game master", "provisional"]) expect(text.includes(w), `"${w}" in ${e.id}`).toBe(false);
    }
    // The hidden causes of the last weeks are on the shelf, for the referee.
    const hidden = entries.filter((e) => e.audience === "hidden").map(whole).join("\n");
    for (const needle of ["he obeyed", "by one point", "saw his party cross", "in order"]) expect(hidden, needle).toContain(needle);
  });

  it("tells the player nothing dated after 15:00 on 27 March 1811", () => {
    const later = [
      /\b(april|may|june|july|august|september|october|november|december)\s+1811\b/i,
      /\b1811-(0[4-9]|1[0-2])\b/,
      /\b1811-03-(2[89]|3[01])\b/,
      /\b(28|29|30|31)(st|th)?\s+(of\s+)?march\s+1811\b/i,
      /\b181[2-9]\b/, // Charles knows no later year
    ];
    for (const e of entries.filter((x) => x.audience === "player")) {
      if (e.gameDate) expect(e.gameDate <= NOW, `${e.id} gameDate`).toBe(true);
      for (const re of later) expect(whole(e), `${e.id} ${re}`).not.toMatch(re);
    }
  });

  it("marks household events Charles has had no word of as hidden and provisional", () => {
    const late = entries.filter((e) => /early april 1811/i.test(e.text) && e.audience !== "outside");
    expect(late.length).toBeGreaterThan(0);
    for (const e of late) {
      expect(e.audience, e.id).toBe("hidden");
      expect(e.text, e.id).toContain("PROVISIONAL");
      expect(e.title.toLowerCase(), e.id).toContain("provisional");
    }
    // Nothing on the shelf, for anyone, is dated after the opening as if it had happened.
    for (const e of entries.filter((x) => x.gameDate && x.gameDate > NOW)) {
      expect(e.audience, e.id).toBe("outside");
      expect(e.text.toLowerCase(), e.id).toMatch(/proposed|not confirmed/);
    }
  });

  it("keeps what only the hidden record or the provisional household play supports away from the player and the out-of-character answerer", () => {
    // Everything a player-side role can be handed: the player's own record, and outside notes that are not spoilers.
    const open = entries.filter((e) => e.audience === "player" || (e.audience === "outside" && !e.spoiler));
    expect(open.length).toBeGreaterThan(60);
    const hiddenOnly = [
      /roll then failed|march roll/i, // the mounted corps not made permanent
      /boats and bread|guadiana|estremoz/i, // Harriet supplying Beresford, mid-March onwards
      /haddon/i, // her secret
      /her surprise/i,
      /peacock|papers are not signed|bird\b/i, // the colours
      /read in every church|treasury is empty/i, // the pensions, late March onwards
      /has not broken with|did not break with|did not refuse/i, // dice on the enemy's side
      /by one point|by two points|saw his party cross|sent a rider back/i,
      /in a queue|careless upstream|few sentries|past fighting/i,
      /needed \d+|rolled \d+|\(\d{2}, \d{2}\)/i,
    ];
    for (const e of open) for (const re of hiddenOnly) expect(whole(e), `${e.id} ${re}`).not.toMatch(re);
    // The same things are still on the shelf for the referee.
    const hidden = entries.filter((e) => e.audience === "hidden").map(whole).join("\n");
    for (const needle of ["Haddon Hall", "was not made permanent", "the boats arrived", "Guadiana", "peacock", "Ney did not break with"]) expect(hidden, needle).toContain(needle);
    // The estimates note stays out of character and keeps its estimates, without their results.
    const estimates = entries.find((e) => e.id === "story-outside-household-estimates")!;
    expect(estimates.audience).toBe("outside");
    expect(estimates.spoiler).toBe(false);
    expect(estimates.text).toContain("made permanent, paid and equipped 80%");
  });

  it("puts the recent campaign on the shelf for the player", () => {
    const recent = entries.filter((e) => e.audience === "player" && e.gameDate && e.gameDate >= "1811-03-05T00:00");
    expect(recent.length).toBeGreaterThanOrEqual(5);
    const text = recent.map(whole).join("\n");
    for (const needle of ["Alfaiates", "I have lost General Junot", "five miles south-east", "I need to be rid of him", "waist-deep on firm gravel", "about 80 French dragoons"]) expect(text, needle).toContain(needle);
    // Figures agree with the opening position.
    expect(text).toContain("430 riflemen, 640 horsemen and four guns");
  });
});

/* ───────────── terrain ───────────── */

type Pt = [number, number];

function inside([x, y]: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function distToLine([px, py]: Pt, line: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i]!;
    const [bx, by] = line[i + 1]!;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2));
    best = Math.min(best, Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay))));
  }
  return best;
}

/** x of the river at height y (the Côa runs north to south down the sketch, so y is monotonic along it). */
function riverX(y: number, river: Pt[]): number {
  for (let i = 0; i < river.length - 1; i++) {
    const [ax, ay] = river[i]!;
    const [bx, by] = river[i + 1]!;
    if (y >= ay && y <= by) return ax + ((y - ay) / (by - ay)) * (bx - ax);
  }
  throw new Error(`no river at y=${y}`);
}

describe("terrain of the opening map", () => {
  const terrain = world.map.terrain;
  const place = (id: string) => {
    const p = world.places.find((x) => x.id === id)!;
    return [p.x, p.y] as Pt;
  };
  const feature = (id: string) => terrain.find((t) => t.id === id)!;
  const coa = world.map.rivers.find((r) => r.id === "coa")!.points as Pt[];
  const AREAS = ["high_ground", "hills", "wood", "marsh", "plain"];

  it("parses, with 28 to 40 features, unique ids and a note on each", () => {
    expect(MapSketch.safeParse(world.map).success).toBe(true);
    expect(terrain.length).toBeGreaterThanOrEqual(28);
    expect(terrain.length).toBeLessThanOrEqual(40);
    expect(new Set(terrain.map((t) => t.id)).size).toBe(terrain.length);
    for (const t of terrain) {
      expect(t.note && t.note.length > 10, `${t.id} note`).toBe(true);
      // Streams that neither play nor the real country names stay unnamed.
      if (t.kind !== "stream") expect(t.name, `${t.id} name`).toBeTruthy();
    }
  });

  it("keeps every point on the 0..100 grid, and outlines to 6..14 points", () => {
    for (const t of terrain) {
      for (const [x, y] of t.points) {
        for (const v of [x, y]) {
          expect(v, t.id).toBeGreaterThanOrEqual(0);
          expect(v, t.id).toBeLessThanOrEqual(100);
        }
      }
      if (AREAS.includes(t.kind)) {
        expect(t.points.length, t.id).toBeGreaterThanOrEqual(6);
        expect(t.points.length, t.id).toBeLessThanOrEqual(14);
      }
      if (!["high_ground", "hills", "ridge"].includes(t.kind)) expect(t.relief, `${t.id} relief`).toBe(1);
    }
  });

  it("puts the oak-wood place, and its north edge, inside the wood", () => {
    const wood = feature("t-oak-wood").points as Pt[];
    expect(inside(place("oak-wood"), wood)).toBe(true);
    expect(inside(place("wood-edge"), wood) || distToLine(place("wood-edge"), [...wood, wood[0]!]) < 0.5).toBe(true);
    // The patrol's ground north of the edge is open, and the fords are not in the trees.
    expect(inside([52, 49.5], wood)).toBe(false);
    for (const id of ["horse-ford", "upper-ford", "sabugal", "ridge", "junot-camp"]) expect(inside(place(id), wood), id).toBe(false);
  });

  it("has Sabugal on or beside the river, and the fords on it", () => {
    expect(distToLine(place("sabugal"), coa)).toBeLessThan(1);
    for (const id of ["horse-ford", "upper-ford", "rapoula"]) expect(distToLine(place(id), coa), id).toBeLessThan(0.01);
    // The brook runs down to the horse ford.
    const brook = feature("t-brook").points as Pt[];
    expect(brook[brook.length - 1]).toEqual(place("horse-ford"));
  });

  it("carries the ridge place on the ridge line, with Junot's ground east of it and the wood west", () => {
    const ridge = feature("t-ridge").points as Pt[];
    expect(distToLine(place("ridge"), ridge)).toBeLessThan(0.01);
    expect(place("junot-camp")[0]).toBeGreaterThan(place("ridge")[0]);
    expect(place("oak-wood")[0]).toBeLessThan(place("ridge")[0]);
    expect(distToLine(place("junot-camp"), feature("t-bivouac-valley").points as Pt[])).toBeLessThan(0.01);
    // The northern spur is the end nearest Sabugal.
    const north = ridge[0]!;
    const south = ridge[ridge.length - 1]!;
    const d = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    expect(d(north, place("sabugal"))).toBeLessThan(d(south, place("sabugal")));
  });

  it("keeps each feature on its own bank of the Côa", () => {
    const eastOnly = ["t-oak-wood", "t-ford-scrub", "t-open-ground", "t-ridge", "t-bivouac-valley", "t-south-hills", "t-alfaiates-upland", "t-brook"];
    const westOnly = ["t-water-meadows", "t-west-rise", "t-guarda-heights"];
    for (const id of eastOnly) for (const [x, y] of feature(id).points) expect(x, `${id} at y=${y}`).toBeGreaterThanOrEqual(riverX(y, coa));
    for (const id of westOnly) for (const [x, y] of feature(id).points) expect(x, `${id} at y=${y}`).toBeLessThanOrEqual(riverX(y, coa));
  });

  it("puts named places in the country they are said to be in", () => {
    expect(inside(place("south-hills"), feature("t-south-hills").points as Pt[])).toBe(true);
    expect(inside(place("guarda"), feature("t-guarda-heights").points as Pt[])).toBe(true);
    expect(inside(place("coria-way"), feature("t-malcata").points as Pt[])).toBe(true);
    expect(inside(place("alfaiates"), feature("t-alfaiates-upland").points as Pt[])).toBe(true);
    // The barn is behind the rise, out of sight of the river.
    const rise = feature("t-west-rise").points as Pt[];
    expect(place("barn")[0]).toBeLessThan(Math.min(...rise.map((p) => p[0])));
    // Hidden places are not given away by a feature of their own.
    for (const t of terrain) expect(`${t.name} ${t.note}`.toLowerCase()).not.toContain("masséna");
  });

  it("marks what was made up for the sketch, and only the well-known geography as real", () => {
    const real = terrain.filter((t) => !t.invented).map((t) => t.id).sort();
    expect(real).toEqual(["t-almeida-plateau", "t-castle-hill", "t-coa-lower-valley", "t-guarda-heights", "t-malcata"]);
  });

  it("says nothing in a terrain note about where anyone stands", () => {
    const text = terrain.map((t) => `${t.name ?? ""} ${t.note}`).join("\n").toLowerCase();
    for (const w of ["reynier", "wellington", "taylor", "sánchez", "patrol", "dragoons", "today", "9,500", "7,000"]) expect(text, w).not.toContain(w);
    for (const f of world.facts) for (const m of f.leakMarkers) expect(text.includes(m.toLowerCase()), m).toBe(false);
  });
});
