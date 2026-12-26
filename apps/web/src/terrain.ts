/**
 * The lie of the land, drawn by hand: geometry only, no React.
 * Everything here works in view units (the map is 100 wide), so strokes, hachures and
 * tufts keep one size whether the sketch is shown close or whole.
 */
import type { MapSketch } from "@desk/contracts";

export type Pt = [number, number];
export type TerrainFeature = MapSketch["terrain"][number];
export type TerrainKind = TerrainFeature["kind"];

export interface TerrainShape {
  f: TerrainFeature;
  /** True for closed outlines (high ground, hills, wood, marsh, plain); false for lines. */
  area: boolean;
  /** Dense points along the smoothed outline or line. */
  dense: Pt[];
  /** The outline (closed) or the line (open). */
  path: string;
  /** Hachures, tufts, reeds: thin strokes. */
  marks: string;
  /** A second, lighter set: inner slopes, valley sides. */
  marks2: string;
  /** Width of the band for valleys and ridges. */
  band: number;
  /** How far marks reach from a line, for keeping its name clear of them. */
  reach: number;
  centre: Pt;
  box: { x0: number; y0: number; x1: number; y1: number };
}

const AREA: TerrainKind[] = ["high_ground", "hills", "wood", "marsh", "plain"];
/** Drawn in this order, lowest first. */
const ORDER: TerrainKind[] = ["plain", "valley", "marsh", "high_ground", "hills", "wood", "ridge", "stream"];

export const TERRAIN_WORDS: Record<TerrainKind, string> = {
  high_ground: "High ground", hills: "Hills", ridge: "Ridge", valley: "Valley", wood: "Wood", marsh: "Marsh", plain: "Open ground", stream: "Stream",
};
export const RELIEF_WORDS = ["", "low, rolling", "marked slopes", "steep"];

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth curve through the points (Catmull-Rom), as a dense run of points. */
export function spline(points: Pt[], closed: boolean, perSeg = 10): Pt[] {
  const n = points.length;
  if (n < 2) return [...points];
  if (n === 2 && !closed) return [points[0]!, points[1]!];
  const p = (i: number): Pt => (closed ? points[((i % n) + n) % n]! : points[Math.max(0, Math.min(n - 1, i))]!);
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    for (let k = 0; k < perSeg; k++) {
      const t = k / perSeg, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

export function polyPath(pts: Pt[], closed: boolean): string {
  if (pts.length === 0) return "";
  return `M ${pts.map((p) => `${n2(p[0])} ${n2(p[1])}`).join(" L ")}${closed ? " Z" : ""}`;
}

export function inside(pt: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Points at even steps along a run, each with the direction of travel. */
export function walk(pts: Pt[], closed: boolean, gap: number): { p: Pt; dir: Pt; t: number }[] {
  const run = closed ? [...pts, pts[0]!] : pts;
  let total = 0;
  for (let i = 1; i < run.length; i++) total += Math.hypot(run[i]![0] - run[i - 1]![0], run[i]![1] - run[i - 1]![1]);
  const out: { p: Pt; dir: Pt; t: number }[] = [];
  if (total <= 0) return out;
  let next = gap / 2, done = 0;
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!, b = run[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len <= 0) continue;
    const dir: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    while (next <= done + len) {
      const k = next - done;
      out.push({ p: [a[0] + dir[0] * k, a[1] + dir[1] * k], dir, t: next / total });
      next += gap;
    }
    done += len;
  }
  return out;
}

function centroid(pts: Pt[]): Pt {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}

function shrink(pts: Pt[], c: Pt, k: number): Pt[] {
  return pts.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k] as Pt);
}

/** Short strokes running up the slope from a closed foot line. */
function hachureRing(ring: Pt[], len: number, gap: number, rnd: () => number): string {
  let d = "";
  for (const { p, dir } of walk(ring, true, gap)) {
    let nx = -dir[1], ny = dir[0];
    if (!inside([p[0] + nx * 0.4, p[1] + ny * 0.4], ring)) { nx = -nx; ny = -ny; }
    const l = len * (0.7 + rnd() * 0.6);
    const skew = (rnd() - 0.5) * 0.35;
    const sx = p[0] + nx * 0.1, sy = p[1] + ny * 0.1;
    d += `M ${n2(sx)} ${n2(sy)} l ${n2(nx * l + dir[0] * skew)} ${n2(ny * l + dir[1] * skew)} `;
  }
  return d;
}

/** Scatter points inside an outline on a loose grid, so marks look placed by hand, not printed. */
function scatter(poly: Pt[], box: TerrainShape["box"], step: number, rnd: () => number, margin: number): Pt[] {
  const out: Pt[] = [];
  let row = 0;
  for (let y = box.y0 + step / 2; y < box.y1; y += step * 0.86, row++) {
    for (let x = box.x0 + (row % 2 ? step : step / 2); x < box.x1; x += step) {
      const p: Pt = [x + (rnd() - 0.5) * step * 0.5, y + (rnd() - 0.5) * step * 0.4];
      if (!inside(p, poly)) continue;
      if (margin > 0 && !(inside([p[0] - margin, p[1]], poly) && inside([p[0] + margin, p[1]], poly) && inside([p[0], p[1] - margin], poly) && inside([p[0], p[1] + margin * 0.6], poly))) continue;
      out.push(p);
    }
  }
  return out;
}

const tuft = (x: number, y: number, s: number) =>
  `M ${n2(x - 0.7 * s)} ${n2(y + 0.3 * s)} a ${n2(0.36 * s)} ${n2(0.36 * s)} 0 0 1 ${n2(0.42 * s)} ${n2(-0.42 * s)} a ${n2(0.4 * s)} ${n2(0.4 * s)} 0 0 1 ${n2(0.62 * s)} ${n2(-0.08 * s)} a ${n2(0.34 * s)} ${n2(0.34 * s)} 0 0 1 ${n2(0.36 * s)} ${n2(0.5 * s)} M ${n2(x)} ${n2(y + 0.3 * s)} l 0 ${n2(0.45 * s)} `;
const reed = (x: number, y: number) =>
  `M ${n2(x - 0.85)} ${n2(y)} h 1.7 M ${n2(x - 0.42)} ${n2(y - 0.1)} l -0.18 -0.6 M ${n2(x)} ${n2(y - 0.1)} l 0 -0.8 M ${n2(x + 0.42)} ${n2(y - 0.1)} l 0.18 -0.6 `;
/** A little hill seen from the side: a hump with a few strokes down its shaded flank. */
function hump(x: number, y: number, w: number, h: number): { line: string; shade: string } {
  const line = `M ${n2(x - w / 2)} ${n2(y)} q ${n2(w * 0.22)} ${n2(-h)} ${n2(w / 2)} ${n2(-h)} q ${n2(w * 0.28)} 0 ${n2(w / 2)} ${n2(h)} `;
  let shade = "";
  for (let i = 0; i < 3; i++) {
    const fx = x + w * (0.12 + i * 0.13), fy = y - h * (0.78 - i * 0.24);
    shade += `M ${n2(fx)} ${n2(fy)} l ${n2(w * 0.07)} ${n2(h * (0.5 - i * 0.1))} `;
  }
  return { line, shade };
}

/** A two-point "area" still has to be an area: a lozenge round the line. */
function capsule(a: Pt, b: Pt, r: number): Pt[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const n: Pt = [-d[1], d[0]];
  return [
    [a[0] - d[0] * r, a[1] - d[1] * r], [a[0] + n[0] * r, a[1] + n[1] * r], [b[0] + n[0] * r, b[1] + n[1] * r],
    [b[0] + d[0] * r, b[1] + d[1] * r], [b[0] - n[0] * r, b[1] - n[1] * r], [a[0] - n[0] * r, a[1] - n[1] * r],
  ];
}

/** Kinds the relief itself shows on a surveyed sheet: there they keep only a name and a place to click. */
export const SHOWN_BY_RELIEF: TerrainKind[] = ["high_ground", "hills", "ridge", "valley"];

export function buildTerrain(terrain: TerrainFeature[] | undefined, project: (x: number, y: number) => Pt, scale: number, surveyed = false): TerrainShape[] {
  const shapes: TerrainShape[] = [];
  for (const f of terrain ?? []) {
    if (!f.points || f.points.length < 2) continue;
    const rnd = seeded(f.id + f.kind);
    const relief = Math.max(1, Math.min(3, f.relief ?? 1));
    const area = AREA.includes(f.kind);
    let pts = f.points.map(([x, y]) => project(x, y));
    let marks = "", marks2 = "", band = 0, reach = 0;

    if (area) {
      const first = pts[0]!, last = pts[pts.length - 1]!;
      if (pts.length > 3 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.01) pts = pts.slice(0, -1);
      if (pts.length < 3) pts = capsule(pts[0]!, pts[1]!, 4 * scale);
    }
    const dense = spline(pts, area, 10);
    const xs = dense.map((p) => p[0]), ys = dense.map((p) => p[1]);
    const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    const centre = area ? centroid(dense) : dense[Math.floor(dense.length / 2)]!;
    const size = Math.min(box.x1 - box.x0, box.y1 - box.y0);

    switch (f.kind) {
      case "high_ground": {
        // Rings of hachures: the foot of the slope, then the shoulders above it.
        const len = [0, 1.15, 1.5, 1.9][relief]!;
        const gap = [0, 1.05, 0.85, 0.68][relief]!;
        marks = hachureRing(dense, len, gap, rnd);
        // The shoulders sit a little off-centre, as a hand would draw them, not as a target.
        const rings = relief === 1 ? [] : relief === 2 ? [0.58] : [0.66, 0.36];
        const lean: Pt = [(rnd() - 0.5) * size * 0.12, -size * (0.03 + rnd() * 0.05)];
        rings.forEach((k, i) => {
          if (size * k < len * 3.2) return;
          const top: Pt = [centre[0] + lean[0] * (i + 1), centre[1] + lean[1] * (i + 1)];
          marks2 += hachureRing(shrink(dense, top, k), len * (0.9 - i * 0.12), gap * (1.15 + i * 0.15), rnd);
        });
        break;
      }
      case "hills": {
        const w = 2.6 + relief * 0.7, h = 0.9 + relief * 0.45;
        for (const [x, y] of scatter(dense, box, 6.4 - relief * 0.5, rnd, w * 0.45)) {
          const g = hump(x, y + h / 2, w * (0.85 + rnd() * 0.3), h * (0.85 + rnd() * 0.3));
          marks += g.line;
          marks2 += g.shade;
        }
        break;
      }
      case "wood":
        for (const [x, y] of scatter(dense, box, 3.5, rnd, 0.7)) marks += tuft(x, y, 0.85 + rnd() * 0.3);
        break;
      case "marsh":
        for (const [x, y] of scatter(dense, box, 2.9, rnd, 0.6)) marks += reed(x, y);
        break;
      case "ridge": {
        const len = [0, 1.3, 1.75, 2.3][relief]!;
        const gap = [0, 1.0, 0.82, 0.66][relief]!;
        for (const { p, dir, t } of walk(dense, false, gap)) {
          const taper = 0.35 + 0.65 * Math.sqrt(Math.sin(Math.PI * Math.min(1, Math.max(0, t))));
          for (const side of [1, -1]) {
            const nx = -dir[1] * side, ny = dir[0] * side;
            const l = len * taper * (0.75 + rnd() * 0.5);
            const skew = (rnd() - 0.5) * 0.3;
            marks += `M ${n2(p[0] + nx * 0.3)} ${n2(p[1] + ny * 0.3)} l ${n2(nx * l + dir[0] * skew)} ${n2(ny * l + dir[1] * skew)} `;
          }
        }
        band = len * 2 + 1.2;
        reach = len + 0.6;
        break;
      }
      case "valley": {
        // A pale floor; faint strokes on either side show the ground rising away from it.
        band = Math.max(7.5, Math.min(13, 6.5 * scale));
        for (const { p, dir } of walk(dense, false, 1.7)) {
          for (const side of [1, -1]) {
            const nx = -dir[1] * side, ny = dir[0] * side;
            const off = band / 2 + 0.25;
            const l = 0.75 + rnd() * 0.55;
            marks2 += `M ${n2(p[0] + nx * off)} ${n2(p[1] + ny * off)} l ${n2(nx * l)} ${n2(ny * l)} `;
          }
        }
        reach = band / 2;
        break;
      }
      case "stream":
        reach = 0.5;
        break;
      case "plain":
        break;
    }
    if (surveyed && SHOWN_BY_RELIEF.includes(f.kind)) {
      marks = "";
      marks2 = "";
      if (f.kind === "valley") band = 5;
      if (f.kind === "ridge") reach = 0;
    }
    shapes.push({ f, area, dense, path: polyPath(dense, area), marks, marks2, band, reach, centre, box });
  }
  return shapes.sort((a, b) => ORDER.indexOf(a.f.kind) - ORDER.indexOf(b.f.kind));
}
