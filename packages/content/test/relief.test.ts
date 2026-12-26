import { describe, expect, it } from "vitest";
import { MapSketch } from "@desk/contracts";
import { openingWorld } from "../src/index";
import { buildElevation, heightAt, lineLength, smoothLine, type Pt } from "../src/relief";

const world = openingWorld();
const map = world.map;
const elevation = map.elevation!;
const river = map.rivers.find((r) => r.id === "coa")!.points as Pt[];
const place = (id: string) => world.places.find((p) => p.id === id)!;
const h = (x: number, y: number) => heightAt(elevation, x, y);

/** Points every `step` units along a line, each with the direction of travel there. */
function along(pts: Pt[], step: number): { p: Pt; dir: Pt }[] {
  const out: { p: Pt; dir: Pt }[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    const dir: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    for (let d = 0; d < len; d += step) out.push({ p: [a[0] + dir[0] * d, a[1] + dir[1] * d], dir });
  }
  const last = pts[pts.length - 1]!, before = pts[pts.length - 2]!;
  const len = Math.hypot(last[0] - before[0], last[1] - before[1]) || 1;
  out.push({ p: last, dir: [(last[0] - before[0]) / len, (last[1] - before[1]) / len] });
  return out;
}

function distanceTo(line: Pt[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y));
  }
  return best;
}

function nearestOn(line: Pt[], x: number, y: number): Pt {
  let best = Infinity, at: Pt = line[0]!;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
    const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
    if (d < best) { best = d; at = [a[0] + dx * t, a[1] + dy * t]; }
  }
  return at;
}

const crosses = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const side = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

describe("the height grid", () => {
  it("parses, and has one height for every point of the grid", () => {
    expect(() => MapSketch.parse(map)).not.toThrow();
    expect(elevation.heights).toHaveLength(elevation.cols * elevation.rows);
    for (const v of elevation.heights) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThan(600);
      expect(v).toBeLessThan(1150);
    }
    expect(elevation.caveat).toMatch(/only the main heights are real/);
  });

  it("is the same every time it is built", () => {
    const again = openingWorld().map.elevation!;
    expect(again.heights).toEqual(elevation.heights);
    const setting = { cols: 20, rows: 20, seed: 7, caveat: "test", surface: [{ x: 0, y: 0, metres: 500 }, { x: 100, y: 100, metres: 600 }], waterLevels: { r: [{ x: 50, y: 0, metres: 400 }, { x: 50, y: 100, metres: 450 }] } };
    const small = { rivers: [{ id: "r", name: "R", points: [[50, 0], [48, 50], [50, 100]] as Pt[] }], terrain: [{ id: "a", kind: "ridge" as const, name: "A", relief: 2, points: [[20, 20], [25, 60]] as Pt[] }] };
    expect(buildElevation(small, setting)).toEqual(buildElevation(small, setting));
    expect(smoothLine([[0, 0], [5, 3], [9, 1]])).toEqual(smoothLine([[0, 0], [5, 3], [9, 1]]));
  });

  it("keeps to the real heights it was given", () => {
    const spot = (name: string) => elevation.spots.find((s) => s.name === name)!.metres;
    // Real figures: Guarda about 1,050 m; the Serra da Malcata 1,000 to 1,070 m; Sabugal roughly 750 m; the plateau towards Almeida 700 to 800 m.
    expect(spot("The heights of Guarda")).toBeGreaterThanOrEqual(1020);
    expect(spot("The heights of Guarda")).toBeLessThanOrEqual(1080);
    expect(spot("Serra da Malcata")).toBeGreaterThanOrEqual(1000);
    expect(spot("Serra da Malcata")).toBeLessThanOrEqual(1070);
    // The town at about 750 m lies between the bridge and the top of its hill.
    expect(spot("River at Sabugal bridge")).toBeLessThan(750);
    expect(spot("River at Sabugal bridge")).toBeGreaterThanOrEqual(715);
    expect(spot("The castle hill at Sabugal")).toBeGreaterThan(750);
    expect(spot("The castle hill at Sabugal")).toBeLessThanOrEqual(795);
    for (const [x, y] of [[62, 6], [70, 12], [80, 18], [66, 20]]) {
      expect(h(x!, y!)).toBeGreaterThan(700);
      expect(h(x!, y!)).toBeLessThan(800);
    }
  });

  it("marks spot heights that agree with the grid", () => {
    expect(elevation.spots.length).toBeGreaterThanOrEqual(8);
    for (const s of elevation.spots) expect(Math.abs(h(s.x, s.y) - s.metres), s.name).toBeLessThanOrEqual(0.5);
    const names = elevation.spots.map((s) => s.name);
    for (const n of ["Serra da Malcata", "The heights of Guarda", "The ridge above Junot", "The castle hill at Sabugal", "River at the horse ford", "River at the upper ford", "River at Rapoula"]) expect(names).toContain(n);
  });
});

describe("the river", () => {
  it("never rises downstream", () => {
    // The points run north to south, which is upstream: so the height must never fall along them.
    let highest = -Infinity;
    for (const { p } of along(river, 0.25)) {
      const here = h(p[0], p[1]);
      expect(here, `river at ${p}`).toBeGreaterThanOrEqual(highest - 0.5);
      highest = Math.max(highest, here);
    }
    expect(h(river[0]![0], river[0]![1])).toBeLessThan(h(50, 40) - 40);
  });

  it("is the lowest ground for some way on either side", () => {
    for (const { p, dir } of along(river, 1)) {
      const water = h(p[0], p[1]);
      for (const reach of [2, 3, 4]) {
        for (const hand of [1, -1]) {
          const x = p[0] - dir[1] * reach * hand, y = p[1] + dir[0] * reach * hand;
          if (x < 0 || x > 100 || y < 0 || y > 100) continue;
          // In a loop the point across may be the river again, or a stream's mouth: then it need only not be lower.
          // In a loop the point across may lie by a lower reach of the river, or at a stream's mouth: then it is that water it must stand above.
          const reachBelow = Math.min(water, h(...nearestOn(river, x, y)));
          const wet = distanceTo(river, x, y) < 2.2 || map.terrain.some((t) => t.kind === "stream" && distanceTo(t.points as Pt[], x, y) < 2.5);
          expect(h(x, y), `${reach} units off the river at ${p}`).toBeGreaterThanOrEqual(wet ? reachBelow - 3 : reachBelow + 2);
        }
      }
    }
  });

  it("has the bridge and every ford on its line and at its level", () => {
    const crossings = world.places.filter((p) => p.kind === "ford" || p.kind === "bridge" || p.id === "sabugal");
    expect(crossings.map((p) => p.id).sort()).toEqual(["horse-ford", "rapoula", "sabugal", "upper-ford"]);
    for (const p of crossings) {
      expect(distanceTo(river, p.x, p.y), p.id).toBeLessThanOrEqual(0.5);
      // No ground within a unit is lower than the water at the crossing, bar the fall of the river itself.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(h(p.x + dx!, p.y + dy!), p.id).toBeGreaterThanOrEqual(h(p.x, p.y) - 2);
    }
    expect(h(50, 30)).toBeLessThan(h(50, 40));
    expect(h(50, 40)).toBeLessThan(h(50, 48));
    expect(h(50, 48)).toBeLessThan(h(51, 60));
  });

  it("winds, and loops round the castle hill at Sabugal", () => {
    expect(river.length).toBeGreaterThan(100);
    expect(lineLength(river) / Math.hypot(river[0]![0] - river[river.length - 1]![0], river[0]![1] - river[river.length - 1]![1])).toBeGreaterThan(1.15);
    const knoll = elevation.spots.find((s) => s.name === "The castle hill at Sabugal")!;
    expect(knoll.metres).toBeGreaterThanOrEqual(h(50, 40) + 25);
    expect(Math.hypot(knoll.x - 50, knoll.y - 40)).toBeLessThanOrEqual(2.5);
    // A true knoll: the neck of land behind it, away from the river, is lower.
    expect(Math.min(h(knoll.x + 2, knoll.y), h(knoll.x + 3, knoll.y))).toBeLessThan(knoll.metres - 8);
    // River to the north, west and south of the knoll.
    expect(distanceTo(river, knoll.x, knoll.y - 3)).toBeLessThan(1.5);
    expect(distanceTo(river, knoll.x, knoll.y + 3)).toBeLessThan(1.5);
    expect(distanceTo(river, knoll.x - 3, knoll.y)).toBeLessThan(1.5);
  });
});

describe("streams", () => {
  const streams = map.terrain.filter((t) => t.kind === "stream");

  it("are six to ten, and each runs downhill all the way to the river", () => {
    expect(streams.length).toBeGreaterThanOrEqual(6);
    expect(streams.length).toBeLessThanOrEqual(10);
    for (const s of streams) {
      const pts = s.points as Pt[];
      const mouth = pts[pts.length - 1]!;
      expect(distanceTo(river, mouth[0], mouth[1]), `${s.id} ends on the river`).toBeLessThanOrEqual(0.3);
      let lowest = Infinity;
      for (const { p } of along(pts, 0.25)) {
        const here = h(p[0], p[1]);
        expect(here, `${s.id} at ${p}`).toBeLessThanOrEqual(lowest + 1.5);
        lowest = Math.min(lowest, here);
      }
      expect(h(pts[0]![0], pts[0]![1]), `${s.id} falls`).toBeGreaterThan(h(mouth[0], mouth[1]) + 30);
      expect(s.note, s.id).toBeTruthy();
    }
  });

  it("lie in their own valleys", () => {
    for (const s of streams) {
      const pts = s.points as Pt[];
      // Leave out the first half-mile, where a stream gathers on an open slope, and its mouth on the river's own floor.
      const middle = along(pts, 0.5).filter(({ p }) => Math.hypot(p[0] - pts[0]![0], p[1] - pts[0]![1]) > 2 && distanceTo(river, p[0], p[1]) > 3);
      expect(middle.length, s.id).toBeGreaterThanOrEqual(4);
      let valley = 0;
      for (const { p, dir } of middle) {
        const bed = h(p[0], p[1]);
        const sides = [h(p[0] - dir[1] * 1.5, p[1] + dir[0] * 1.5), h(p[0] + dir[1] * 1.5, p[1] - dir[0] * 1.5)];
        if (Math.min(...sides) > bed) valley++;
        expect(Math.min(...sides), `${s.id} at ${p}: no ground beside the bed is well below it`).toBeGreaterThan(bed - 3);
      }
      expect(valley / middle.length, s.id).toBeGreaterThanOrEqual(0.8);
    }
  });
});

describe("high ground", () => {
  it("stands every ridge crest above the ground three units to either side", () => {
    const ridges = map.terrain.filter((t) => t.kind === "ridge");
    expect(ridges.length).toBeGreaterThanOrEqual(2);
    for (const r of ridges) {
      for (const { p, dir } of along(r.points as Pt[], 1)) {
        const crest = h(p[0], p[1]);
        expect(crest, `${r.id} at ${p}, one side`).toBeGreaterThan(h(p[0] - dir[1] * 3, p[1] + dir[0] * 3));
        expect(crest, `${r.id} at ${p}, other side`).toBeGreaterThan(h(p[0] + dir[1] * 3, p[1] - dir[0] * 3));
      }
    }
  });

  it("puts the places on ground that fits what is said of them", () => {
    const at = (id: string) => h(place(id).x, place(id).y);
    // The ridge looks down on the bivouac, and over the wood to Sabugal.
    expect(at("ridge")).toBeGreaterThan(at("junot-camp") + 40);
    expect(at("ridge")).toBeGreaterThan(at("oak-wood") + 40);
    // The wood: a gentle slope up from the river, with a hollow in the middle of it.
    expect(at("oak-wood")).toBeGreaterThan(at("horse-ford") + 20);
    expect(h(56, 53)).toBeGreaterThan(h(52, 53));
    expect((h(56, 53) - h(52, 53)) / 4).toBeLessThan(25); // under about one in sixteen
    expect(h(54, 53)).toBeLessThan(h(53, 53)); // the hollow has a rim on the river side
    expect(h(54, 53)).toBeLessThan(h(55, 53));
    // The barn is out of sight of the river behind the rise.
    expect(h(43, 47)).toBeGreaterThan(at("barn") + 15);
    expect(at("barn")).toBeGreaterThan(at("horse-ford") + 30);
    // Guarda stands high; the country falls towards Almeida.
    expect(at("guarda")).toBeGreaterThan(at("guarda-road") + 80);
    expect(at("almeida-way")).toBeLessThan(at("sabugal") + 30);
    expect(at("alfaiates")).toBeGreaterThan(at("sabugal") + 40);
  });
});

describe("terrain", () => {
  it("keeps every feature that was there before, and covers the whole sheet", () => {
    const ids = map.terrain.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["t-oak-wood", "t-ford-scrub", "t-open-ground", "t-brook", "t-water-meadows", "t-ridge", "t-bivouac-valley", "t-west-rise", "t-south-hills", "t-malcata", "t-alfaiates-upland", "t-guarda-heights", "t-coa-lower-valley"]) expect(ids).toContain(id);
    for (const t of map.terrain) {
      expect(t.note, t.id).toBeTruthy();
      for (const [x, y] of t.points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
      }
    }
    // Every quarter of every quarter of the sheet has some feature in or across it.
    for (let gx = 0; gx < 4; gx++) for (let gy = 0; gy < 4; gy++) {
      const inCell = ([x, y]: readonly [number, number]) => x >= gx * 25 && x <= gx * 25 + 25 && y >= gy * 25 && y <= gy * 25 + 25;
      expect(map.terrain.some((t) => t.points.some(inCell)), `ground in cell ${gx},${gy}`).toBe(true);
    }
  });
});

describe("roads", () => {
  /** Routes that run off the true-to-scale part of the sheet, or are too short to wind. See NOTES.md, section 11. */
  const OFF_SCALE = ["r-southhills-coria", "r-alfaiates-coria", "r-rapoula-almeida", "r-alfaiates-rodrigo", "r-barn-westroad"];
  const line = (id: string): Pt[] => {
    const r = world.routes.find((x) => x.id === id)!;
    return [[place(r.from).x, place(r.from).y], ...((r.path ?? []) as Pt[]), [place(r.to).x, place(r.to).y]];
  };

  it("gives every route a winding line, bar the 400 yards into the wood", () => {
    expect(world.routes.filter((r) => !r.path).map((r) => r.id)).toEqual(["r-edge-wood"]);
    for (const r of world.routes) {
      if (!r.path) continue;
      expect(r.path.length, r.id).toBeGreaterThanOrEqual(2);
      for (const [x, y] of r.path) {
        expect(x, r.id).toBeGreaterThanOrEqual(0);
        expect(x, r.id).toBeLessThanOrEqual(100);
        expect(y, r.id).toBeGreaterThanOrEqual(0);
        expect(y, r.id).toBeLessThanOrEqual(100);
      }
    }
  });

  it("draws each at a length that fits its miles", () => {
    for (const r of world.routes) {
      if (!r.path) continue;
      const drawn = lineLength(line(r.id));
      const straight = Math.hypot(place(r.from).x - place(r.to).x, place(r.from).y - place(r.to).y);
      if (OFF_SCALE.includes(r.id)) {
        // The sheet is squeezed here: the line cannot be as long as the miles. It must still wind, and not wander.
        expect(drawn / straight, r.id).toBeGreaterThan(1.01);
        expect(drawn / straight, r.id).toBeLessThan(1.6);
        expect(drawn, r.id).toBeLessThan(r.miles / 0.25);
      } else {
        expect(drawn / (r.miles / 0.25), r.id).toBeGreaterThanOrEqual(0.8);
        expect(drawn / (r.miles / 0.25), r.id).toBeLessThanOrEqual(1.6);
      }
    }
  });

  it("crosses the river only at a ford or the bridge", () => {
    const onRiver = (p: Pt) => distanceTo(river, p[0], p[1]) < 0.01;
    for (const r of world.routes) {
      const pts = line(r.id);
      let crossings = 0;
      for (let i = 1; i < pts.length; i++) {
        if (onRiver(pts[i - 1]!) || onRiver(pts[i]!)) continue; // the stretch that starts or ends at the crossing itself
        for (let k = 1; k < river.length; k++) if (crosses(pts[i - 1]!, pts[i]!, river[k - 1]!, river[k]!)) crossings++;
      }
      expect(crossings, r.id).toBe(0);
    }
  });

  it("goes round the summits, not over them", () => {
    for (const s of elevation.spots.filter((x) => /Malcata|hills to the south|Guarda|knolls|Broken/.test(x.name ?? ""))) {
      for (const r of world.routes) expect(distanceTo(line(r.id), s.x, s.y), `${r.id} and ${s.name}`).toBeGreaterThan(1.5);
    }
  });

  it("runs the hidden halt along the known Guarda road, so the road's line gives nothing away", () => {
    const known = line("r-sabugal-guardaroad");
    for (const id of ["r-massena-sabugal", "r-guardaroad-massena"]) {
      expect(world.routes.find((r) => r.id === id)!.knownToPlayer).toBe(false);
      for (const [x, y] of line(id)) expect(distanceTo(known, x, y), id).toBeLessThan(0.01);
    }
  });
});
