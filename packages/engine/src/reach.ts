/**
 * Where a formation could have got to since the last word of it.
 *
 * The sheet is flooded outwards from the place it was last reported, at the pace such a formation
 * makes: fast along roads and tracks, slow over open ground, slower again uphill, in woods and in
 * marsh, and not at all across the river except where a route crosses it. A patrol leaves the road
 * easily; a corps with its guns and waggons hardly can. Everything that could be reached in the
 * hours gone by is the area. Only the map passed in is used, so pass the character's own.
 */
import type { Echelon, Branch, MapSketch, Place, Route } from "@desk/contracts";

type Pt = [number, number];
const N = 101;

/** Miles an hour on a good road, as a whole formation and not its fastest rider; and how much of that is kept off the road. */
const PACE: Record<Echelon, { road: number; off: number }> = {
  army: { road: 1.6, off: 0.12 },
  corps: { road: 2, off: 0.2 },
  division: { road: 2.2, off: 0.3 },
  brigade: { road: 2.5, off: 0.45 },
  garrison: { road: 2, off: 0.3 },
  detachment: { road: 3, off: 0.6 },
  irregulars: { road: 3, off: 0.8 },
};
const UNITS_PER_MILE = 4;
const KIND_PACE: Record<Route["kind"], number> = { road: 1, track: 0.8, cross_country: 0.6 };
export const REACH_MAX_HOURS = 18;

export interface ReachInput {
  map: MapSketch;
  places: Pick<Place, "id" | "x" | "y">[];
  routes: Pick<Route, "from" | "to" | "kind" | "path" | "crossing">[];
  from: Pt;
  hours: number;
  echelon: Echelon;
  branch: Branch;
}

function stamp(grid: Float32Array, line: Pt[], radius: number, value: number, max = true) {
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i]!, [bx, by] = line[i + 1]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
    for (let s = 0; s <= steps; s++) {
      const x = ax + ((bx - ax) * s) / steps, y = ay + ((by - ay) * s) / steps;
      for (let j = Math.max(0, Math.floor(y - radius)); j <= Math.min(N - 1, Math.ceil(y + radius)); j++) {
        for (let k = Math.max(0, Math.floor(x - radius)); k <= Math.min(N - 1, Math.ceil(x + radius)); k++) {
          if (Math.hypot(k - x, j - y) > radius) continue;
          const at = j * N + k;
          grid[at] = max ? Math.max(grid[at]!, value) : value;
        }
      }
    }
  }
}

function inside(poly: Pt[], x: number, y: number): boolean {
  let within = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** Hours to cross one unit of ground in each cell; Infinity where it cannot go. */
function costField(input: ReachInput): Float32Array {
  const { map, places, routes, echelon, branch } = input;
  const pace = PACE[echelon];
  const mounted = branch === "cavalry" ? 1.35 : 1;
  const roadSpeed = pace.road * mounted * UNITS_PER_MILE;

  // How good the going is in each cell, as a share of road speed.
  const going = new Float32Array(N * N).fill(pace.off);
  for (const t of map.terrain) {
    if ((t.kind !== "wood" && t.kind !== "marsh") || t.points.length < 3) continue;
    const slow = t.kind === "wood" ? 0.5 : 0.3;
    const xs = t.points.map((p) => p[0]), ys = t.points.map((p) => p[1]);
    for (let j = Math.max(0, Math.floor(Math.min(...ys))); j <= Math.min(N - 1, Math.ceil(Math.max(...ys))); j++) {
      for (let k = Math.max(0, Math.floor(Math.min(...xs))); k <= Math.min(N - 1, Math.ceil(Math.max(...xs))); k++) {
        if (inside(t.points as Pt[], k, j)) going[j * N + k] = pace.off * slow;
      }
    }
  }
  const e = map.elevation;
  if (e && e.heights.length >= e.cols * e.rows) {
    const h = (k: number, j: number) => {
      const c = Math.min(e.cols - 1, Math.max(0, Math.round((k / (N - 1)) * (e.cols - 1)))), r = Math.min(e.rows - 1, Math.max(0, Math.round((j / (N - 1)) * (e.rows - 1))));
      return e.heights[r * e.cols + c] ?? 0;
    };
    for (let j = 0; j < N; j++) {
      for (let k = 0; k < N; k++) {
        // One unit is about 400 metres: rise over run.
        const grade = Math.hypot(h(k + 1, j) - h(k - 1, j), h(k, j + 1) - h(k, j - 1)) / 800;
        going[j * N + k]! /= 1 + grade * 9;
      }
    }
  }

  // The river stops everything, except where a route goes over it.
  const water = new Float32Array(N * N);
  for (const r of map.rivers) stamp(water, r.points as Pt[], 0.9, 1);

  const road = new Float32Array(N * N);
  const open = new Float32Array(N * N);
  const at = new Map(places.map((p) => [p.id, [p.x, p.y] as Pt]));
  for (const r of routes) {
    const a = at.get(r.from), b = at.get(r.to);
    if (!a || !b) continue;
    const line: Pt[] = [a, ...((r.path ?? []) as Pt[]), b];
    stamp(road, line, 0.75, KIND_PACE[r.kind]);
    const c = r.crossing;
    const passable = !c || (branch === "cavalry" ? c.horse : echelon === "detachment" || echelon === "irregulars" ? c.foot || c.horse : c.foot && (c.guns || echelon === "brigade"));
    // Only a route with a crossing goes over the water; one that merely ends on the bank does not.
    if (c && passable) stamp(open, line, 0.75, 1);
  }

  const cost = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (water[i]! > 0 && open[i]! === 0) { cost[i] = Infinity; continue; }
    const share = road[i]! > 0 ? Math.max(road[i]!, going[i]!) : going[i]!;
    cost[i] = 1 / (roadSpeed * Math.max(0.02, share));
  }
  return cost;
}

/** Outlines of the cells marked in `mask`, as closed rings on the grid. */
function outlines(mask: Uint8Array): Pt[][] {
  const on = (k: number, j: number) => k >= 0 && j >= 0 && k < N && j < N && mask[j * N + k] === 1;
  // Each edge between a marked and an unmarked cell, walked with the marked cell on the right.
  const next = new Map<string, Pt[]>();
  const add = (a: Pt, b: Pt) => { const key = `${a[0]},${a[1]}`; (next.get(key) ?? next.set(key, []).get(key)!).push(b); };
  for (let j = 0; j < N; j++) {
    for (let k = 0; k < N; k++) {
      if (!on(k, j)) continue;
      const x0 = k - 0.5, x1 = k + 0.5, y0 = j - 0.5, y1 = j + 0.5;
      if (!on(k, j - 1)) add([x0, y0], [x1, y0]);
      if (!on(k + 1, j)) add([x1, y0], [x1, y1]);
      if (!on(k, j + 1)) add([x1, y1], [x0, y1]);
      if (!on(k - 1, j)) add([x0, y1], [x0, y0]);
    }
  }
  const rings: Pt[][] = [];
  for (const [key, outs] of next) {
    while (outs.length) {
      const start = key.split(",").map(Number) as Pt;
      const ring: Pt[] = [start];
      let cur = outs.pop()!;
      let guard = 0;
      while ((cur[0] !== start[0] || cur[1] !== start[1]) && guard++ < 50000) {
        ring.push(cur);
        const o = next.get(`${cur[0]},${cur[1]}`);
        if (!o || !o.length) break;
        cur = o.pop()!;
      }
      // Drop the points in the middle of straight runs.
      const lean: Pt[] = ring.filter((p, i) => {
        const a = ring[(i + ring.length - 1) % ring.length]!, b = ring[(i + 1) % ring.length]!;
        return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
      });
      if (lean.length >= 4) rings.push(lean.map(([x, y]) => [Math.min(100, Math.max(0, x)), Math.min(100, Math.max(0, y))]));
    }
  }
  const size = (r: Pt[]) => Math.abs(r.reduce((a, [x, y], i) => { const [nx, ny] = r[(i + 1) % r.length]!; return a + x * ny - nx * y; }, 0));
  return rings.sort((a, b) => size(b) - size(a));
}

const cache = new Map<string, Pt[][]>();

export function reachArea(input: ReachInput): Pt[][] {
  const hours = Math.min(REACH_MAX_HOURS, input.hours);
  if (!(hours > 0.25)) return [];
  const [fx, fy] = input.from;
  const key = JSON.stringify([fx, fy, Math.round(hours * 4), input.echelon, input.branch, input.map.title, input.routes.length, input.places.length, input.routes.map((r) => (r.crossing ? `${+r.crossing.foot}${+r.crossing.horse}${+r.crossing.guns}` : "")).join("")]);
  const kept = cache.get(key);
  if (kept) return kept;

  const cost = costField(input);
  const time = new Float64Array(N * N).fill(Infinity);
  // A small binary heap of [time, cell].
  const heap: [number, number][] = [];
  const push = (t: number, c: number) => {
    heap.push([t, c]);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; }
  };
  const pop = () => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  // It was last seen "about here": everything within a unit and a half is where it starts, river or no.
  for (let j = Math.max(0, Math.floor(fy - 1.5)); j <= Math.min(N - 1, Math.ceil(fy + 1.5)); j++) {
    for (let k = Math.max(0, Math.floor(fx - 1.5)); k <= Math.min(N - 1, Math.ceil(fx + 1.5)); k++) {
      if (Math.hypot(k - fx, j - fy) <= 1.5) { time[j * N + k] = 0; push(0, j * N + k); }
    }
  }
  // A start cell in the water (a force reported "at the ford") leaves at the pace of the ground it steps onto.
  const usable = (c: number, n: number) => (Number.isFinite(cost[c]!) ? cost[c]! : cost[n]!);
  while (heap.length) {
    const [t, c] = pop();
    if (t > time[c]! || t > hours) continue;
    const k = c % N, j = (c - k) / N;
    for (let dj = -1; dj <= 1; dj++) {
      for (let dk = -1; dk <= 1; dk++) {
        if (!dj && !dk) continue;
        const nk = k + dk, nj = j + dj;
        if (nk < 0 || nj < 0 || nk >= N || nj >= N) continue;
        const n = nj * N + nk;
        if (!Number.isFinite(cost[n]!)) continue;
        const nt = t + (Math.hypot(dk, dj) * (usable(c, n) + cost[n]!)) / 2;
        if (nt < time[n]! && nt <= hours) { time[n] = nt; push(nt, n); }
      }
    }
  }
  const mask = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) mask[i] = time[i]! <= hours ? 1 : 0;
  const rings = outlines(mask).slice(0, 6);
  if (cache.size > 200) cache.clear();
  cache.set(key, rings);
  return rings;
}
