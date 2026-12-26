import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Strategic, Theatre } from "@desk/contracts";
import { openingWorld } from "../src/index";

const world = openingWorld();
const theatre = world.theatre!;
const strategic = world.strategic!;
const notes = readFileSync(fileURLToPath(new URL("../NOTES.md", import.meta.url)), "utf8");

type Pt = [number, number];

/** Every string anywhere inside a value. */
function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

/** Distance in degrees from a point to the nearest part of any of the lines. */
function distance([px, py]: Pt, lines: Pt[][]): number {
  let best = Infinity;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, ay] = line[i]!, [bx, by] = line[i + 1]!;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
    }
  }
  return best;
}

const placeAt = (id: string): Pt => {
  const p = theatre.places.find((x) => x.id === id);
  if (!p) throw new Error(`no place ${id}`);
  return [p.lon, p.lat];
};
const river = (name: string): Pt[][] => theatre.rivers.filter((r) => r.name === name).map((r) => r.points as Pt[]);

/** The height of the relief cell that holds a point. */
function heightAt([lon, lat]: Pt): number {
  const { cols, rows, heights } = theatre.relief!;
  const b = theatre.bounds;
  const c = Math.min(cols - 1, Math.floor(((lon - b.west) / (b.east - b.west)) * cols));
  const r = Math.min(rows - 1, Math.floor(((b.north - lat) / (b.north - b.south)) * rows));
  return heights[r * cols + c]!;
}

describe("the operational picture", () => {
  it("parses, and is dated at the opening", () => {
    expect(world.theatre).toBeDefined();
    expect(Theatre.safeParse(theatre).success).toBe(true);
    expect(theatre.asOf).toBe(world.now);
  });

  it("keeps every place, force, label, road and line inside the bounds", () => {
    const b = theatre.bounds;
    const inside = (lon: number, lat: number) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
    for (const p of theatre.places) expect(inside(p.lon, p.lat), `place ${p.id}`).toBe(true);
    for (const l of theatre.labels) expect(inside(l.lon, l.lat), `label ${l.text}`).toBe(true);
    for (const f of theatre.forces) {
      expect(inside(f.lon, f.lat), `force ${f.id}`).toBe(true);
      for (const [lon, lat] of f.heading) expect(inside(lon, lat), `heading of ${f.id}`).toBe(true);
    }
    expect(inside(theatre.focus.lon, theatre.focus.lat)).toBe(true);
    const all = [...theatre.coast, ...theatre.rivers.map((r) => r.points), ...theatre.borders.map((r) => r.points), ...theatre.roads.map((r) => r.points)];
    for (const line of all) for (const [lon, lat] of line) expect(inside(lon, lat)).toBe(true);
  });

  it("has unique ids, and a note on every place", () => {
    for (const list of [theatre.places, theatre.forces]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    for (const p of theatre.places) expect(p.note, p.id).toBeTruthy();
  });

  it("ties forces only to units Charles has a belief about", () => {
    const units = new Map(world.units.map((u) => [u.id, u]));
    const believed = new Set(world.beliefs.filter((b) => b.holder === "charles" && b.subject.kind === "unit").map((b) => b.subject.id));
    const tied = theatre.forces.filter((f) => f.tacticalUnitIds.length > 0);
    expect(tied.map((f) => f.id).sort()).toEqual(["drouet", "junot", "ney", "reynier", "sanchez", "wellington"]);
    for (const f of tied) {
      for (const id of f.tacticalUnitIds) {
        const u = units.get(id);
        expect(u, `${f.id}: unit ${id} exists`).toBeDefined();
        expect(u!.side === "french" || u!.side === "allied", `${id} side`).toBe(true);
        expect(u!.side, `${f.id} and ${id} are on the same side`).toBe(f.side);
        expect(u!.playerCommand ?? false, `${id} is not his own`).toBe(false);
        expect(believed.has(id), `Charles has a belief about ${id}`).toBe(true);
      }
    }
    // The unit he has no belief about stands for nothing on this sheet.
    expect(theatre.forces.some((f) => f.tacticalUnitIds.includes("french-reserve"))).toBe(false);
    // Open knowledge is certain or probable; the one honest guess is the part of the French army nobody has placed.
    for (const f of theatre.forces) {
      if (f.id === "massena-train") expect(f.certainty).toBe("guess");
      else expect(["certain", "probable"], f.id).toContain(f.certainty);
    }
  });

  it("holds the places as they stand in this timeline", () => {
    const held = (id: string) => theatre.places.find((p) => p.id === id)!.held;
    for (const id of ["almeida", "ciudad-rodrigo", "badajoz", "sabugal", "madrid", "seville", "salamanca"]) expect(held(id), id).toBe("french");
    for (const id of ["lisbon", "cadiz", "coimbra", "oporto", "elvas", "torres-vedras", "abrantes"]) expect(held(id), id).toBe("allied");
    expect(theatre.places.find((p) => p.id === "badajoz")!.note).toContain("14 March");
  });

  it("puts the cities on their coasts and rivers", () => {
    expect(distance(placeAt("lisbon"), theatre.coast as Pt[][])).toBeLessThan(0.15);
    expect(distance(placeAt("cadiz"), theatre.coast as Pt[][])).toBeLessThan(0.15);
    const on: [string, string][] = [
      ["coimbra", "Mondego"], ["badajoz", "Guadiana"], ["merida", "Guadiana"], ["sabugal", "Côa"], ["ciudad-rodrigo", "Águeda"],
      ["oporto", "Douro"], ["santarem", "Tagus"], ["abrantes", "Tagus"], ["talavera", "Tagus"], ["seville", "Guadalquivir"],
      ["cordoba", "Guadalquivir"], ["salamanca", "Tormes"], ["coria", "Alagón"], ["zaragoza", "Ebro"],
    ];
    for (const [id, name] of on) {
      expect(river(name).length, `${name} is present`).toBeGreaterThan(0);
      expect(distance(placeAt(id), river(name)), `${id} on the ${name}`).toBeLessThan(0.15);
    }
    // The rivers the campaign names are all there.
    for (const name of ["Mondego", "Côa", "Águeda", "Zêzere", "Guadiana", "Tagus", "Douro", "Minho", "Guadalquivir", "Ebro"]) expect(river(name).length, name).toBeGreaterThan(0);
    // Right banks: Almeida east of the Côa, Elvas west of Badajoz, Wellington west of the river and the brigade east of it.
    expect(placeAt("almeida")[0]).toBeGreaterThan(-6.95);
    expect(placeAt("elvas")[0]).toBeLessThan(placeAt("badajoz")[0]);
    const force = (id: string) => theatre.forces.find((f) => f.id === id)!;
    expect(force("wellington").lon).toBeLessThan(placeAt("sabugal")[0]);
    expect(force("manners-brigade").lon).toBeGreaterThan(placeAt("sabugal")[0]);
    expect(force("manners-brigade").lat).toBeLessThan(placeAt("sabugal")[1]);
    // The frontiers.
    expect(theatre.borders.map((b) => b.name)).toEqual(expect.arrayContaining(["Portugal and Spain", "Spain and France"]));
  });

  it("has a relief grid that matches the real ground", () => {
    const r = theatre.relief!;
    expect(r.heights.length).toBe(r.cols * r.rows);
    expect(r.cols).toBeGreaterThanOrEqual(120);
    expect(r.heights.every((h) => Number.isInteger(h) && h >= 0)).toBe(true);
    expect(r.credit).toContain("Copernicus");
    expect(r.credit).toContain("Natural Earth");
    expect(heightAt(placeAt("lisbon"))).toBeLessThan(200);
    expect(heightAt(placeAt("guarda"))).toBeGreaterThan(700);
    expect(heightAt([-9.8, 37.0])).toBe(0); // open sea off Cape St Vincent
    expect(heightAt([-3.3, 37.07])).toBeGreaterThan(1800); // the Sierra Nevada
    expect(heightAt(placeAt("madrid"))).toBeGreaterThan(500);
  });

  it("aims every arrow where the force is said to be going", () => {
    const force = (id: string) => theatre.forces.find((f) => f.id === id)!;
    const end = (id: string) => force(id).heading[force(id).heading.length - 1]!;
    expect(end("reynier")).toEqual(placeAt("ciudad-rodrigo"));
    expect(end("junot")).toEqual(placeAt("ciudad-rodrigo"));
    expect(end("ney")).toEqual(placeAt("sabugal"));
    expect(end("wellington")).toEqual(placeAt("alfaiates"));
    expect(end("massena-army")).toEqual(placeAt("ciudad-rodrigo"));
    expect(end("beresford")).toEqual(placeAt("badajoz"));
    // The focus is the ground of the tactical sheet, by Sabugal.
    expect(Math.hypot(theatre.focus.lon - placeAt("sabugal")[0], theatre.focus.lat - placeAt("sabugal")[1])).toBeLessThan(0.1);
  });

  it("draws each force with the rank its name gives it", () => {
    for (const f of theatre.forces) {
      if (/garrison/i.test(f.name)) expect(f.echelon, f.name).toBe("garrison");
      else if (/\barmy\b/i.test(f.name)) expect(f.echelon, f.name).toBe("army");
      else if (/\bcorps\b/i.test(f.name)) expect(f.echelon, f.name).toBe("corps");
      else if (/\bdivision\b/i.test(f.name)) expect(f.echelon, f.name).toBe("division");
      else if (/\bbrigade\b/i.test(f.name)) expect(f.echelon, f.name).toBe("brigade");
      else if (/\b(bands|lancers)\b/i.test(f.name)) expect(f.echelon, f.name).toBe("irregulars");
    }
    // Not everything is left at the default.
    expect(new Set(theatre.forces.map((f) => f.echelon)).size).toBeGreaterThanOrEqual(5);
    const unit = (id: string) => world.units.find((u) => u.id === id)!;
    expect(unit("wellington-advance").echelon).toBe("army");
    expect(unit("sanchez-lancers").echelon).toBe("irregulars");
    expect(unit("french-patrol").echelon).toBe("detachment");
  });

  it("keeps the generated data small", () => {
    const dir = fileURLToPath(new URL("../src/theatre/", import.meta.url));
    const generated = readdirSync(dir).filter((f) => f.includes(".generated."));
    expect(generated.length).toBeGreaterThan(0);
    const bytes = generated.reduce((a, f) => a + statSync(dir + f).size, 0);
    expect(bytes).toBeLessThan(1_200_000);
    const points = [...theatre.coast, ...theatre.rivers.map((r) => r.points), ...theatre.borders.map((r) => r.points)].reduce((a, l) => a + l.length, 0);
    expect(points).toBeLessThan(6000);
  });
});

describe("the strategic picture", () => {
  it("parses, and is dated at the opening", () => {
    expect(world.strategic).toBeDefined();
    expect(Strategic.safeParse(strategic).success).toBe(true);
    expect(strategic.asOf).toBe(world.now);
    const words = strategic.summary.split(/\s+/).length;
    expect(words).toBeGreaterThan(100);
    expect(words).toBeLessThan(200);
    expect(strategic.watch.length).toBeGreaterThanOrEqual(4);
    expect(strategic.watch.length).toBeLessThanOrEqual(6);
  });

  it("shades the lands of Europe by the power that holds them", () => {
    const lands = strategic.europe!.lands;
    expect(lands.length).toBeGreaterThan(30);
    const ids = new Set(strategic.powers.map((p) => p.id));
    for (const l of lands) {
      if (l.powerId !== undefined) expect(ids.has(l.powerId), `${l.name} is given to a real power`).toBe(true);
      for (const ring of l.rings) {
        expect(ring.length).toBeGreaterThanOrEqual(4);
        expect(ring[0]).toEqual(ring[ring.length - 1]);
      }
    }
    // Every power but the patriot government shut up in Cádiz has ground of its own.
    for (const id of ids) expect(lands.some((l) => l.powerId === id), `${id} has land`).toBe(true);
    const owner = (name: string) => lands.find((l) => l.name === name)?.powerId;
    // The states are those of 1811, not modern countries.
    expect(owner("Kingdom of Sicily")).toBe("sicily");
    expect(owner("Kingdom of Prussia")).toBe("prussia");
    expect(owner("Duchy of Warsaw")).toBe("warsaw");
    expect(owner("Kingdom of Westphalia")).toBe("rhine");
    expect(owner("First French Empire")).toBe("france");
    expect(owner("Kingdom of Sardinia")).toBeUndefined();
    expect(lands.some((l) => ["Germany", "Poland", "Italy", "Belgium"].includes(l.name))).toBe(false);
    // The capital of each power stands on its own land.
    const inRing = (ring: Pt[], x: number, y: number) => {
      let within = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
      }
      return within;
    };
    for (const p of strategic.powers) {
      if (p.id === "spain-cadiz") continue;
      const on = lands.filter((l) => l.rings.some((r) => inRing(r as Pt[], p.lon, p.lat)));
      // A capital on the very shore may fall just outside a simplified outline.
      if (on.length) expect(on.map((l) => l.powerId), `${p.name} stands on its own land`).toContain(p.id);
    }
  });

  it("covers the fronts and the capitals asked for", () => {
    expect(strategic.fronts.map((f) => f.id)).toEqual(["portuguese-frontier", "estremadura", "andalusia", "rest-of-spain", "river-plate", "wider-war"]);
    expect(strategic.politics.map((p) => p.id)).toEqual(expect.arrayContaining(["london", "paris", "lisbon", "cadiz", "river-plate"]));
    expect(strategic.powers.map((p) => p.id)).toEqual(expect.arrayContaining(["france", "britain", "russia", "austria", "prussia", "portugal", "sweden", "denmark", "ottoman"]));
    const b = strategic.europe!.bounds;
    for (const p of strategic.powers) {
      expect(p.lon >= b.west && p.lon <= b.east && p.lat >= b.south && p.lat <= b.north, p.id).toBe(true);
      expect(distance([p.lon, p.lat], strategic.europe!.coast as Pt[][]), `${p.id} is in Europe`).toBeLessThan(6);
    }
    for (const line of strategic.europe!.coast) for (const [lon, lat] of line) expect(lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north).toBe(true);
    // London and Lisbon are by the sea on the small map too.
    expect(distance([-0.128, 51.507], strategic.europe!.coast as Pt[][])).toBeLessThan(0.6);
    expect(distance([-9.139, 38.722], strategic.europe!.coast as Pt[][])).toBeLessThan(0.3);
  });

  it("lists the divergences oldest first, none later than the opening", () => {
    const ds = strategic.divergences;
    expect(ds.length).toBeGreaterThanOrEqual(25);
    expect(ds.length).toBeLessThanOrEqual(45);
    expect(new Set(ds.map((d) => d.id)).size).toBe(ds.length);
    for (let i = 0; i < ds.length; i++) {
      expect(ds[i]!.sortDate <= world.now, ds[i]!.id).toBe(true);
      if (i > 0) expect(ds[i - 1]!.sortDate <= ds[i]!.sortDate, ds[i]!.id).toBe(true);
    }
    // The ones the story's own table and live play name.
    for (const id of ["div-montevideo", "div-buenos-aires", "div-cintra", "div-corunna", "div-wellingtons-title", "div-no-talavera", "div-walcheren", "div-alburquerque", "div-bussaco", "div-coimbra", "div-massenas-retreat", "div-the-mondego", "div-soult-cannot-come", "div-the-turn-south"]) {
      expect(ds.some((d) => d.id === id), id).toBe(true);
    }
    expect(ds.find((d) => d.id === "div-soult-cannot-come")!.ittl).toContain("14 March");
    expect(ds.find((d) => d.id === "div-bussaco")!.ittl).toContain("16 October 1810");
  });

  it("tells no history after 27 March 1811", () => {
    const later = /\b(?:April|May|June|July|August|September|October|November|December)\s+1811\b/;
    const laterYear = /\b1[89](?:1[2-9]|[2-9]\d)\b|\b19\d\d\b/;
    const day = /\b(2[89]|30|31)(?:st|th)? (?:of )?March 1811\b/;
    for (const d of strategic.divergences) {
      for (const text of [d.when, d.topic, d.otl, d.ittl, d.consequence ?? ""]) {
        expect(text, d.id).not.toMatch(later);
        expect(text, d.id).not.toMatch(laterYear);
        expect(text, d.id).not.toMatch(day);
      }
    }
    // The rest of both pictures as well, bar the credit line with its copyright years.
    const rest = strings([strategic.headline, strategic.summary, strategic.fronts, strategic.politics, strategic.powers, strategic.watch, theatre.places, theatre.forces, theatre.caveat, theatre.title]).join("\n");
    expect(rest).not.toMatch(later);
    expect(rest).not.toMatch(laterYear);
    // Names from the real spring and summer that must not appear as hints.
    for (const word of ["Fuentes", "Albuera", "Marmont", "Barrosa", "Sabugal on 3"]) expect(rest + strings(strategic.divergences).join("\n"), word).not.toContain(word);
  });

  it("leaks no hidden marker, hidden place or hidden note into either picture", () => {
    const text = strings([theatre.title, theatre.caveat, theatre.labels, theatre.places, theatre.roads.map((r) => r.name), theatre.forces, theatre.focus, strategic.headline, strategic.summary, strategic.fronts, strategic.politics, strategic.powers, strategic.watch, strategic.divergences])
      .join("\n")
      .toLowerCase();
    for (const f of world.facts) for (const m of f.leakMarkers) expect(text.includes(m.toLowerCase()), `"${m}" (${f.id})`).toBe(false);
    expect(text.includes("masséna's headquarters")).toBe(false);
    for (const p of world.people) if (p.hiddenNote) expect(text.includes(p.hiddenNote.toLowerCase())).toBe(false);
    // Nothing from the provisional household story of mid-March onwards, which Charles has not heard.
    for (const word of ["peacock", "estremoz", "bridge boats", "5,000 pairs"]) expect(text, word).not.toContain(word);
    // No dice.
    expect(text).not.toMatch(/\brolled\b|\bneeded \d+/);
  });

  it("writes down in NOTES.md what was carried over from real history", () => {
    expect(notes).toContain("## 12. The wider pictures");
    const line = notes.split("\n").find((l) => l.startsWith("PICTURES:"));
    expect(line, "NOTES.md has a PICTURES line").toBeDefined();
    const inNotes = Object.fromEntries([...line!.matchAll(/(\w+)=(\d+)/g)].map((m) => [m[1], Number(m[2])]));
    expect(inNotes).toEqual({ places: theatre.places.length, forces: theatre.forces.length, divergences: strategic.divergences.length });
  });
});
