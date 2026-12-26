import { describe, expect, it } from "vitest";
import type { Echelon } from "@desk/contracts";
import { buildPlayerView } from "../src/index.ts";
import { branchOfComposition, branchOfWords, echelonOfMen, echelonOfWords } from "../src/echelon.ts";
import { reachArea } from "../src/reach.ts";
import { makeWorld } from "./fixture.ts";

type Pt = [number, number];
const area = (ring: Pt[]) => Math.abs(ring.reduce((a, [x, y], i) => { const [nx, ny] = ring[(i + 1) % ring.length]!; return a + x * ny - nx * y; }, 0)) / 2;
const within = (ring: Pt[], x: number, y: number) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** Reach from Eastby (70,50), east of the river at x = 50. The ford (50,50) takes no guns; the bridge (50,80) takes all. */
function reach(hours: number, echelon: Echelon, from: Pt = [70, 50]) {
  const w = makeWorld();
  return reachArea({ map: w.map, places: w.places, routes: w.routes, from, hours, echelon, branch: "infantry" });
}

describe("rank and arm", () => {
  it("reckons rank from numbers", () => {
    expect([40, 1080, 4000, 9500, 38000].map(echelonOfMen)).toEqual(["detachment", "brigade", "division", "corps", "army"]);
  });
  it("reads rank and arm from the words", () => {
    expect(echelonOfWords("Reynier's corps")).toBe("corps");
    expect(echelonOfWords("French garrison of Almeida")).toBe("garrison");
    expect(echelonOfWords("The bands of the Sierra")).toBe("irregulars");
    expect(echelonOfWords("A dragoon patrol")).toBe("detachment");
    expect(echelonOfWords("Something on the road")).toBeUndefined();
    expect(branchOfWords("A dragoon patrol")).toBe("cavalry");
    expect(branchOfWords("Four guns in the wood")).toBe("artillery");
    expect(branchOfWords("A French corps with its guns")).toBe("infantry");
  });
  it("reads the arm from a composition", () => {
    expect(branchOfComposition([{ arm: "horse", men: 100, guns: 0 }])).toBe("cavalry");
    expect(branchOfComposition([{ arm: "rifles", men: 430, guns: 0 }, { arm: "horse", men: 590, guns: 0 }])).toBe("mixed");
    expect(branchOfComposition([{ arm: "infantry", men: 9000, guns: 12 }, { arm: "horse", men: 800, guns: 0 }])).toBe("infantry");
  });
});

describe("where a force could have got to", () => {
  it("gives closed outlines on the sheet, and none for a fresh report", () => {
    expect(reach(0.1, "corps")).toEqual([]);
    const rings = reach(6, "corps");
    expect(rings.length).toBeGreaterThan(0);
    for (const r of rings) {
      expect(r.length).toBeGreaterThanOrEqual(4);
      for (const [x, y] of r) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(100); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(100); }
      // Every step runs along a cell edge or its corner, so the ring has no jumps and closes on itself.
      r.forEach((p, i) => { const q = r[(i + 1) % r.length]!; expect(p[0] === q[0] || p[1] === q[1]).toBe(true); });
    }
  });

  it("widens with every hour", () => {
    const sizes = [1, 2, 4, 8, 16].map((h) => area(reach(h, "corps")[0]!));
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeGreaterThan(sizes[i - 1]!);
  });

  it("runs out along the road and hardly at all across country", () => {
    const ring = reach(2, "corps")[0]!;
    const d = 12 / Math.hypot(20, 40); // twelve units down the road to Farham
    expect(within(ring, 70 + 20 * d, 50 + 40 * d)).toBe(true);
    expect(within(ring, 70, 38)).toBe(false); // twelve units due north, no road
    expect(within(ring, 82, 50)).toBe(false);
  });

  it("stops at the river away from a crossing it can use", () => {
    // A corps has guns: the ford is shut to it, and the bridge is more than three hours off.
    const corps = reach(3, "corps").flat();
    expect(Math.min(...corps.map((p) => p[0]))).toBeGreaterThanOrEqual(48.5);
    // A patrol takes the ford.
    const patrol = reach(3, "detachment").flat();
    expect(Math.min(...patrol.map((p) => p[0]))).toBeLessThan(47);
    // Given time the corps comes round by the bridge, and still never crosses between the two.
    const late = reach(9, "corps");
    expect(late.some((r) => within(r, 47, 80))).toBe(true);
    expect(late.some((r) => within(r, 45, 20))).toBe(false);
  });

  it("ties an army to the roads more than a patrol", () => {
    const off = (e: Echelon) => { const r = reach(4, e, [80, 20])[0]!; return area(r); }; // open country, no road near
    expect(off("detachment")).toBeGreaterThan(off("brigade"));
    expect(off("brigade")).toBeGreaterThan(off("corps"));
    expect(off("corps")).toBeGreaterThan(off("army"));
  });
});

describe("the view's markers", () => {
  it("draws rank, arm and the area from the report, never from the true unit", () => {
    const w = makeWorld();
    const before = buildPlayerView(w).markers.find((m) => m.id === "belief:b1")!;
    expect(before.echelon).toBe("corps");
    expect(before.branch).toBe("infantry");
    expect(before.driftArea.length).toBeGreaterThan(0);
    // Change everything hidden about it: numbers, arm, place.
    const e = w.units.find((u) => u.id === "enemy1")!;
    e.composition = [{ arm: "horse", men: 150, guns: 0 }];
    e.placeId = "far";
    const after = buildPlayerView(w).markers.find((m) => m.id === "belief:b1")!;
    expect(after).toEqual(before);
  });

  it("gives his own units their rank and no area", () => {
    const own = buildPlayerView(makeWorld()).markers.filter((m) => m.id.startsWith("own:"));
    expect(own.find((m) => m.id === "own:bde")).toMatchObject({ echelon: "brigade", branch: "mixed", driftArea: [] });
    expect(own.find((m) => m.id === "own:picket")).toMatchObject({ echelon: "detachment", branch: "cavalry", driftArea: [] });
  });

  it("is quick", () => {
    const w = makeWorld();
    const t = performance.now();
    for (let h = 1; h <= 8; h++) reachArea({ map: w.map, places: w.places, routes: w.routes, from: [70, 50], hours: h + 0.37, echelon: "division", branch: "cavalry" });
    expect(performance.now() - t).toBeLessThan(400);
  });
});
