/**
 * Relief for a map sketch: a height grid built from the map's own rivers and terrain, so that the
 * ground and the features drawn on it always agree. Pure and deterministic: no clock, no Math.random.
 *
 * Conventions (the same 0..100 grid as places; y = 0 is north, x = 0 is west):
 * - a river's level comes from the setting's water levels, so the order of its points does not matter;
 * - a stream (terrain kind "stream") is listed source first and ends on the river it feeds;
 * - a ridge or a valley is a line along the crest or the floor; other kinds are closed outlines.
 */

export type Pt = [number, number];

export interface ReliefFeature {
  id: string;
  kind: "high_ground" | "hills" | "ridge" | "valley" | "wood" | "marsh" | "plain" | "stream";
  name?: string;
  points: Pt[];
  relief?: number;
}

export interface ReliefMap {
  rivers: { id: string; name: string; points: Pt[] }[];
  terrain?: ReliefFeature[];
}

export interface ReliefSetting {
  cols: number;
  rows: number;
  seed: number;
  /** Height of the open upland surface at a few points, before valleys and hills. Blended smoothly between them. */
  surface: { x: number; y: number; metres: number }[];
  /** Water level at points along each river, by river id. Must fall in the direction of flow. */
  waterLevels: Record<string, { x: number; y: number; metres: number }[]>;
  /** Extra points to mark with their height, such as fords. Summits and crests are found from the terrain. */
  mark?: { name: string; x: number; y: number }[];
  caveat: string;
}

export interface Elevation {
  cols: number;
  rows: number;
  heights: number[];
  caveat: string;
  spots: { name?: string; x: number; y: number; metres: number }[];
}

/* ───────────── lines ───────────── */

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round2 = (n: number) => Math.round(n * 100) / 100;

export function lineLength(pts: Pt[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  return total;
}

/**
 * A smooth curve through every given point (centripetal Catmull-Rom), with `perSegment` points for each
 * stretch. The given points come back exactly; the ones between are rounded to two places.
 */
export function smoothLine(pts: Pt[], perSegment = 4): Pt[] {
  if (pts.length < 3) return pts.map((p) => [p[0], p[1]] as Pt);
  const out: Pt[] = [];
  const at = (i: number): Pt => {
    if (i < 0) return [2 * pts[0]![0] - pts[1]![0], 2 * pts[0]![1] - pts[1]![1]];
    if (i >= pts.length) {
      const a = pts[pts.length - 1]!;
      const b = pts[pts.length - 2]!;
      return [2 * a[0] - b[0], 2 * a[1] - b[1]];
    }
    return pts[i]!;
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const t0 = 0;
    const t1 = t0 + Math.sqrt(dist(p0, p1)) || 1e-6;
    const t2 = t1 + (Math.sqrt(dist(p1, p2)) || 1e-6);
    const t3 = t2 + (Math.sqrt(dist(p2, p3)) || 1e-6);
    out.push([p1[0], p1[1]]);
    for (let k = 1; k < perSegment; k++) {
      const t = t1 + ((t2 - t1) * k) / perSegment;
      const mix = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
        const w = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
      };
      const a1 = mix(p0, p1, t0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
      const b1 = mix(a1, a2, t0, t2), b2 = mix(a2, a3, t1, t3);
      const c = mix(b1, b2, t1, t2);
      out.push([round2(c[0]), round2(c[1])]);
    }
  }
  const last = pts[pts.length - 1]!;
  out.push([last[0], last[1]]);
  return out;
}

/** The winding line of a road between two places, through the given turning points. Ends are left off. */
export function windingPath(from: Pt, via: Pt[], to: Pt, perSegment = 3): Pt[] {
  return smoothLine([from, ...via, to], perSegment).slice(1, -1);
}

interface Nearest { d: number; arc: number; }

/** A polyline with cumulative lengths, for nearest-point questions. */
class Line {
  readonly cum: number[] = [0];
  readonly length: number;
  constructor(readonly pts: Pt[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1]! + dist(pts[i - 1]!, pts[i]!));
    this.length = this.cum[this.cum.length - 1]!;
  }
  nearest(x: number, y: number): Nearest {
    let best = Infinity, arc = 0;
    const p = this.pts;
    for (let i = 1; i < p.length; i++) {
      const ax = p[i - 1]![0], ay = p[i - 1]![1];
      const dx = p[i]![0] - ax, dy = p[i]![1] - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - x, ey = ay + dy * t - y;
      const d2 = ex * ex + ey * ey;
      if (d2 < best) { best = d2; arc = this.cum[i - 1]! + Math.sqrt(len2) * t; }
    }
    return { d: Math.sqrt(best), arc };
  }
  /** The point at a distance along the line, and the direction of travel there. */
  at(arc: number): { p: Pt; dir: Pt } {
    const p = this.pts;
    let i = 1;
    while (i < p.length - 1 && this.cum[i]! < arc) i++;
    const seg = this.cum[i]! - this.cum[i - 1]! || 1e-9;
    const t = Math.min(1, Math.max(0, (arc - this.cum[i - 1]!) / seg));
    const a = p[i - 1]!, b = p[i]!;
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg] };
  }
}

/* ───────────── small tools ───────────── */

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Seeded value noise, about -1..1, one lump per `wavelength` units. */
function noise(x: number, y: number, wavelength: number, seed: number): number {
  const fx = x / wavelength, fy = y / wavelength;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = smooth(fx - ix), ty = smooth(fy - iy);
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed), c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty) * 2 - 1;
}

/** Distance from the outline, positive inside. Edges that lie along the edge of the sheet are not counted: the ground goes on beyond it. */
function insideDistance(poly: Pt[], x: number, y: number): number {
  let inside = false, best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!, b = poly[i]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    const onEdge = (a[0] === b[0] && (a[0] === 0 || a[0] === 100)) || (a[1] === b[1] && (a[1] === 0 || a[1] === 100));
    if (onEdge) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
    if (d < best) best = d;
  }
  return inside ? best : -best;
}

/** Height at any point of the sheet, read from the grid between its four nearest heights. */
export function heightAt(e: { cols: number; rows: number; heights: number[] }, x: number, y: number): number {
  const fx = Math.min(e.cols - 1, Math.max(0, (x / 100) * (e.cols - 1)));
  const fy = Math.min(e.rows - 1, Math.max(0, (y / 100) * (e.rows - 1)));
  const c = Math.min(e.cols - 2, Math.floor(fx)), r = Math.min(e.rows - 2, Math.floor(fy));
  const tx = fx - c, ty = fy - r;
  const h = (cc: number, rr: number) => e.heights[rr * e.cols + cc]!;
  return lerp(lerp(h(c, r), h(c + 1, r), tx), lerp(h(c, r + 1), h(c + 1, r + 1), tx), ty);
}

/* ───────────── the ground ───────────── */

const HIGH = { amp: [70, 115, 165], skirt: [3, 4.5, 6] };
const HILLS = { amp: [32, 62, 105], skirt: [1.3, 2.4, 3.4] };
const RIDGE = { amp: [36, 50, 110], width: [1.5, 1.7, 2.2] };

interface Crest { line: Line; amp: number; width: number; spurs: { a: Pt; b: Pt; amp: number }[]; seed: number; }

function makeCrest(f: ReliefFeature, index: number, seed: number): Crest {
  const r = Math.min(3, Math.max(1, f.relief ?? 1)) - 1;
  const line = new Line(f.points);
  const amp = RIDGE.amp[r]!, width = RIDGE.width[r]!;
  const spurs: Crest["spurs"] = [];
  // A spur every three units or so, on alternate sides, each at its own angle and length.
  let side = hash(index, 7, seed) < 0.5 ? 1 : -1;
  for (let arc = 1.6, k = 0; arc < line.length - 1.2; arc += 2.6 + hash(index, k, seed + 3) * 1.2, k++) {
    const { p, dir } = line.at(arc);
    const lean = (hash(index, k, seed + 5) - 0.5) * 0.9;
    const nx = -dir[1] * side, ny = dir[0] * side;
    const ux = nx * Math.cos(lean) + dir[0] * Math.sin(lean), uy = ny * Math.cos(lean) + dir[1] * Math.sin(lean);
    const len = 2 + hash(index, k, seed + 9) * 1.4;
    spurs.push({ a: p, b: [p[0] + ux * len, p[1] + uy * len], amp: amp * (0.45 + 0.2 * hash(index, k, seed + 11)) });
    side = -side;
  }
  return { line, amp, width, spurs, seed: seed + index * 17 };
}

function crestRaise(c: Crest, x: number, y: number): number {
  const n = c.line.nearest(x, y);
  if (n.d > c.width * 3 + 4) return 0;
  // The crest dips to saddles and rises to knobs along its length.
  const along = 0.84 + 0.16 * noise(n.arc, 0, 3.2, c.seed);
  let best = c.amp * along * Math.exp(-((n.d / c.width) ** 2));
  for (const s of c.spurs) {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
    const len2 = dx * dx + dy * dy;
    let t = ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(s.a[0] + dx * t - x, s.a[1] + dy * t - y);
    const h = s.amp * (1 - 0.85 * t) * Math.exp(-((d / (c.width * 0.6)) ** 2));
    if (h > best) best = h;
  }
  return best;
}

interface Water {
  line: Line;
  /** Water level at a distance along the line. */
  level: (arc: number) => number;
  /** Half the width of the flat floor, and the reach of the inner and outer valley sides. */
  floor: number;
  inner: number;
  outer: (arc: number) => number;
}

/** 0 on the valley floor, 1 where the valley has faded into the country round it. */
function side(w: Water, d: number, arc: number): number {
  const beyond = d - w.floor;
  if (beyond <= 0) return 0;
  return 0.5 * smooth(beyond / w.inner) + 0.5 * smooth(beyond / w.outer(arc));
}

function interpolate(table: [number, number][], at: number): number {
  if (at <= table[0]![0]) return table[0]![1];
  for (let i = 1; i < table.length; i++) {
    const a = table[i - 1]!, b = table[i]!;
    if (at <= b[0]) return lerp(a[1], b[1], (at - a[0]) / (b[0] - a[0] || 1e-9));
  }
  return table[table.length - 1]![1];
}

/** Build the height grid. The same inputs always give the same grid. */
export function buildElevation(map: ReliefMap, setting: ReliefSetting): Elevation {
  const { cols, rows, seed } = setting;
  const terrain = map.terrain ?? [];
  const relief = (f: ReliefFeature) => Math.min(3, Math.max(1, f.relief ?? 1)) - 1;

  const highs = terrain.filter((f) => f.kind === "high_ground");
  const hills = terrain.filter((f) => f.kind === "hills").map((f) => {
    const xs = f.points.map((p) => p[0]), ys = f.points.map((p) => p[1]);
    // A single knoll is one hill; a wide outline is a country of many.
    const small = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 5;
    return { ...f, small };
  });
  const crests = terrain.filter((f) => f.kind === "ridge").map((f, i) => ({ f, crest: makeCrest(f, i, seed) }));
  const troughs = terrain.filter((f) => f.kind === "valley").map((f) => {
    const line = new Line(f.points);
    const width = Math.min(3, Math.max(0.9, line.length / 6));
    // A short line is a hollow, a closed dip; a long one is a broad, shallow valley.
    return { line, width, depth: line.length < 4 ? 24 : 14 + 2 * width };
  });

  /** The open upland: the surface points blended, then rolled by noise at three scales. */
  const upland = (x: number, y: number): number => {
    let sum = 0, weight = 0;
    for (const a of setting.surface) {
      const w = Math.exp(-((x - a.x) ** 2 + (y - a.y) ** 2) / (2 * 20 * 20)) + 1e-9;
      sum += w * a.metres;
      weight += w;
    }
    return sum / weight + 24 * noise(x, y, 17, seed) + 14 * noise(x, y, 7.5, seed + 1) + 5 * noise(x, y, 3.1, seed + 2);
  };

  /** Pushes an outline in and out, so that no hill keeps the straight edges of its sketch. */
  const ragged = (x: number, y: number, by: number) => by * (noise(x, y, 6.3, seed + 40) + 0.5 * noise(x, y, 2.9, seed + 41));

  /** The ground before any water has cut into it. */
  const uncut = (x: number, y: number): number => {
    let h = upland(x, y);
    for (const f of highs) {
      const r = relief(f), k = HIGH.skirt[r]!;
      const sd = insideDistance(f.points, x, y) + ragged(x, y, k * 0.45);
      if (sd < -k) continue;
      const shape = 0.62 * smooth((sd + k) / (2 * k)) + 0.38 * smooth(sd / (2.2 * k));
      h += HIGH.amp[r]! * shape * (0.86 + 0.2 * noise(x, y, 6, seed + 20) + 0.1 * noise(x, y, 2.7, seed + 21));
    }
    for (const f of hills) {
      const r = relief(f), k = f.small ? 0.8 : HILLS.skirt[r]!;
      const sd = insideDistance(f.points, x, y) + (f.small ? 0 : ragged(x, y, Math.max(1.5, k * 0.45)));
      if (sd < -k) continue;
      const lumps = f.small ? 0.92 : 0.62 + 0.5 * noise(x, y, 5.5, seed + 30) + 0.14 * noise(x, y, 2.4, seed + 31);
      h += HILLS.amp[r]! * smooth((sd + k) / (2 * k)) * lumps;
    }
    for (const { crest } of crests) h += crestRaise(crest, x, y);
    for (const t of troughs) {
      const n = t.line.nearest(x, y);
      if (n.d < t.width * 3) h -= t.depth * Math.exp(-((n.d / t.width) ** 2));
    }
    return h;
  };

  // Rivers: level from the setting, valley widening downstream.
  const rivers: Water[] = map.rivers.map((r) => {
    const line = new Line(r.points);
    const table = (setting.waterLevels[r.id] ?? []).map((a) => [line.nearest(a.x, a.y).arc, a.metres] as [number, number]).sort((a, b) => a[0] - b[0]);
    if (table.length < 2) throw new Error(`relief: river ${r.id} needs at least two water levels`);
    const low = table[0]![1] < table[table.length - 1]![1] ? table[0]![0] : table[table.length - 1]![0];
    const span = Math.abs(table[table.length - 1]![0] - table[0]![0]) || 1;
    return {
      line,
      level: (arc) => interpolate(table, arc),
      floor: 1,
      inner: 1.5,
      outer: (arc) => lerp(8.5, 4, Math.min(1, Math.abs(arc - low) / span)),
    };
  });

  /** The ground with the rivers' valleys cut, and the level and distance of the nearest river. */
  const withRivers = (x: number, y: number): { h: number; d: number; level: number } => {
    let h = uncut(x, y), d = Infinity, level = h;
    for (const w of rivers) {
      const n = w.line.nearest(x, y);
      const s = w.level(n.arc);
      // The country always stands above the river, and climbs away from it.
      const stands = Math.max(h - s, Math.min(34, 5 + 3.5 * n.d));
      h = s + stands * side(w, n.d, n.arc);
      if (n.d < d) { d = n.d; level = s; }
    }
    return { h, d, level };
  };

  /** The ground with the rivers' valleys and the given streams' valleys cut. */
  const withStreams = (x: number, y: number, cut: Water[]): { h: number; d: number; level: number } => {
    const r = withRivers(x, y);
    let h = r.h;
    // A stream gives way to the river at its mouth, so the river's own floor is never disturbed.
    const yields = smooth((r.d - 0.6) / 1.2);
    for (const w of cut) {
      const n = w.line.nearest(x, y);
      if (n.d > w.floor + 5) continue;
      const s = w.level(n.arc);
      // Beside its bed the ground stands a little above the water, even on the downhill hand of a brook
      // that slants across a slope. Past the ends of the line, and beyond its valley, nothing is raised.
      const reach = w.floor + w.outer(n.arc);
      const beside = n.arc > 0.01 && n.arc < w.line.length - 0.01;
      const bank = beside ? 7 * smooth(n.d / 1.5) * (1 - smooth((n.d - 1.5) / (reach - 1.5))) * smooth(n.arc / 2) : 0;
      const stands = Math.max(h - s, bank);
      if (stands <= 0) continue;
      h = lerp(h, s + stands * side(w, n.d, n.arc), yields);
    }
    return { h, d: r.d, level: r.level };
  };

  // Streams: each follows the ground down to its river, never rising on the way. The longest are cut
  // first, so that a brook finds the valley of the stream beside it already there.
  const streams: Water[] = [];
  const streamLines = terrain.filter((f) => f.kind === "stream").map((f) => new Line(smoothLine(f.points, 3)));
  streamLines.sort((a, b) => b.length - a.length);
  for (const line of streamLines) {
    const dense = line.pts;
    const withRivers = (x: number, y: number) => withStreams(x, y, streams);
    const mouth = dense[dense.length - 1]!;
    const end = withRivers(mouth[0], mouth[1]);
    const mouthLevel = end.d < 2 ? end.level : end.h - 4;
    const table: [number, number][] = [];
    const step = 0.4;
    let prev = Infinity;
    for (let arc = 0; ; arc = Math.min(line.length, arc + step)) {
      const { p, dir } = line.at(arc);
      const t = arc / line.length;
      const ground = withRivers(p[0], p[1]);
      const cut = (8 + 8 * t) * smooth(ground.d / 2.5) * smooth(arc / 1.5);
      // Where it runs across a slope it cuts its own gully: the bed lies below the ground on both hands.
      const reach = 2 * smooth(ground.d / 3) * smooth(arc / 3);
      let lowest = ground.h;
      for (const k of [-1, -0.5, 0.5, 1]) lowest = Math.min(lowest, withRivers(p[0] - dir[1] * reach * k, p[1] + dir[0] * reach * k).h);
      let s = Math.min(prev - 0.6 * step, lowest - cut);
      s = Math.max(s, mouthLevel + 0.6 * (line.length - arc));
      table.push([arc, s]);
      prev = s;
      if (arc >= line.length) break;
    }
    // No waterfalls: working up from the mouth, the bed never climbs faster than about one in thirty.
    for (let i = table.length - 2; i >= 0; i--) {
      const steepest = table[i + 1]![1] + 13 * (table[i + 1]![0] - table[i]![0]);
      if (table[i]![1] > steepest) table[i]![1] = steepest;
    }
    streams.push({ line, level: (arc) => interpolate(table, arc), floor: 0.75, inner: 1, outer: (arc) => 2 + 2.2 * (arc / line.length) });
  }

  const ground = (x: number, y: number): number => withStreams(x, y, streams).h;

  const heights: number[] = new Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      heights[r * cols + c] = Math.round(ground((c * 100) / (cols - 1), (r * 100) / (rows - 1)) * 10) / 10;
    }
  }
  const grid = { cols, rows, heights };

  // Spot heights, read back from the grid so that they can never disagree with it.
  const spots: Elevation["spots"] = [];
  const node = (c: number, r: number) => ({ x: round2((c * 100) / (cols - 1)), y: round2((r * 100) / (rows - 1)), metres: Math.round(heights[r * cols + c]!) });
  const summit = (name: string | undefined, keep: (x: number, y: number) => boolean) => {
    let best = -Infinity, bc = -1, br = -1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const h = heights[r * cols + c]!;
      if (h > best && keep((c * 100) / (cols - 1), (r * 100) / (rows - 1))) { best = h; bc = c; br = r; }
    }
    if (bc >= 0) spots.push({ ...(name ? { name } : {}), ...node(bc, br) });
  };
  for (const f of [...highs, ...hills]) if (f.name) summit(f.name, (x, y) => insideDistance(f.points, x, y) > 0);
  for (const { f, crest } of crests) if (f.name) summit(f.name, (x, y) => crest.line.nearest(x, y).d < 0.75);
  for (const m of setting.mark ?? []) spots.push({ name: m.name, x: m.x, y: m.y, metres: Math.round(heightAt(grid, m.x, m.y)) });

  return { cols, rows, heights, caveat: setting.caveat, spots };
}
