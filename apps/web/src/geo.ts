/** Real geography on a flat sheet: longitude and latitude, east-west shrunk by the cosine of the middle latitude. No React. */
import type { GeoBounds } from "@desk/contracts";

export type Pt = [number, number];
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface Projection { W: number; H: number; to: (lon: number, lat: number) => Pt; milesPerUnit: number }

export function projection(b: GeoBounds, W: number): Projection {
  const k = Math.cos((((b.north + b.south) / 2) * Math.PI) / 180);
  const spanX = Math.max(1e-6, (b.east - b.west) * k), spanY = Math.max(1e-6, b.north - b.south);
  const s = W / spanX;
  return { W, H: spanY * s, to: (lon, lat) => [(lon - b.west) * k * s, (b.north - lat) * s], milesPerUnit: 69.05 / s };
}

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
export const linePath = (pts: Pt[], close = false) => (pts.length < 2 ? "" : `M ${pts.map((p) => `${n2(p[0])} ${n2(p[1])}`).join(" L ")}${close ? " Z" : ""}`);

export function isClosed(ring: ReadonlyArray<readonly [number, number]>): boolean {
  if (ring.length < 4) return false;
  const a = ring[0]!, b = ring[ring.length - 1]!;
  return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
}

export function inRing(ring: ReadonlyArray<readonly [number, number]>, x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Points along a smooth curve through the given ones (a bowed line when there are only two). */
export function curve(points: Pt[], bow = 0.14, per = 10): Pt[] {
  if (points.length < 2) return points;
  if (points.length === 2) {
    const [a, b] = points as [Pt, Pt];
    const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * bow, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * bow;
    const out: Pt[] = [];
    for (let i = 0; i <= per * 2; i++) {
      const t = i / (per * 2), u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * mx + t * t * b[0], u * u * a[1] + 2 * u * t * my + t * t * b[1]]);
    }
    return out;
  }
  const p = (i: number): Pt => points[Math.max(0, Math.min(points.length - 1, i))]!;
  const out: Pt[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    for (let s = i === 0 ? 0 : 1; s <= per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return out;
}

export function lengthOf(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return l;
}

/** The line with `from` units cut off its start and `to` off its end. */
export function trim(pts: Pt[], from: number, to: number): Pt[] {
  const total = lengthOf(pts);
  const a = Math.min(from, total * 0.4), b = total - Math.min(to, total * 0.5);
  const out: Pt[] = [];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1]!, q = pts[i]!;
    const seg = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const at = (d: number): Pt => { const t = seg ? (d - run) / seg : 0; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    if (run + seg >= a && out.length === 0) out.push(at(a));
    if (out.length > 0) {
      if (run + seg >= b) { out.push(at(b)); return out; }
      out.push(q);
    }
    run += seg;
  }
  return out;
}

export const hits = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
/** Rough width of a run of text at a size, in the sheet's units. */
export const textWidth = (text: string, size: number, bold = false) => text.length * size * (bold ? 0.56 : 0.5);
