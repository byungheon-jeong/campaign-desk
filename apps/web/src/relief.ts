/**
 * Continuous relief from the map's elevation grid: hill-shading with a faint height tint,
 * contour lines, and what the ground is like at a point. No React.
 * The shading is painted once per map, view and theme into a small picture; contours are
 * traced on a finer interpolated field so they stay smooth when the Close view enlarges them.
 */
import type { MapSketch } from "@desk/contracts";

export type Elevation = NonNullable<MapSketch["elevation"]>;
export type Pt = [number, number];
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** The part of the sheet on screen. View units = map units * scale + offset. */
export interface Frame { vx: number; vy: number; vw: number; vh: number; scale: number; ox: number; oy: number }

export interface ContourLabel { x: number; y: number; angle: number; text: string }
export interface Relief {
  /** Shaded picture covering the frame, as a data URL. Empty when no canvas is to be had. */
  image: string;
  /** Ordinary contours, one path. */
  contours: string;
  /** Every fourth or fifth contour, a little heavier. */
  index: string;
  labels: ContourLabel[];
  interval: number;
  indexEvery: number;
  min: number;
  max: number;
}

const n1 = (v: number) => (Math.round(v * 100) / 100).toString();

/* ---------- the grid ---------- */

interface Stats { min: number; max: number; zf: number }
const statsOf = new WeakMap<Elevation, Stats>();

function raw(e: Elevation, c: number, r: number): number {
  const cc = c < 0 ? 0 : c >= e.cols ? e.cols - 1 : c;
  const rr = r < 0 ? 0 : r >= e.rows ? e.rows - 1 : r;
  return e.heights[rr * e.cols + cc] ?? 0;
}

/** Whole-map figures: the height range, and how much to exaggerate slope so shading reads. */
export function stats(e: Elevation): Stats {
  const had = statsOf.get(e);
  if (had) return had;
  let min = Infinity, max = -Infinity;
  for (const h of e.heights) { if (h < min) min = h; if (h > max) max = h; }
  if (!Number.isFinite(min)) { min = 0; max = 1; }
  const ux = 100 / (e.cols - 1), uy = 100 / (e.rows - 1);
  const grads: number[] = [];
  for (let r = 0; r < e.rows; r++) {
    for (let c = 0; c < e.cols; c++) {
      const gx = (raw(e, c + 1, r) - raw(e, c - 1, r)) / (2 * ux);
      const gy = (raw(e, c, r + 1) - raw(e, c, r - 1)) / (2 * uy);
      grads.push(Math.hypot(gx, gy));
    }
  }
  grads.sort((a, b) => a - b);
  const g = grads[Math.floor(grads.length * 0.86)] || 1;
  const s: Stats = { min, max, zf: 0.95 / Math.max(g, 1e-6) };
  statsOf.set(e, s);
  return s;
}

const cub = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);

/** Height in metres at a point of the 0..100 sheet, smoothly interpolated (and held at the edges). */
export function heightAt(e: Elevation, x: number, y: number): number {
  const fx = Math.max(0, Math.min(e.cols - 1, (x / 100) * (e.cols - 1)));
  const fy = Math.max(0, Math.min(e.rows - 1, (y / 100) * (e.rows - 1)));
  const c = Math.min(e.cols - 2, Math.floor(fx)), r = Math.min(e.rows - 2, Math.floor(fy));
  const tx = fx - c, ty = fy - r;
  const row = (rr: number) => cub(raw(e, c - 1, rr), raw(e, c, rr), raw(e, c + 1, rr), raw(e, c + 2, rr), tx);
  return cub(row(r - 1), row(r), row(r + 1), row(r + 2), ty);
}

/** Heights sampled over the frame on a regular lattice of (nx + 1) by (ny + 1) points. */
function field(e: Elevation, f: Frame, nx: number, ny: number): Float32Array {
  const out = new Float32Array((nx + 1) * (ny + 1));
  // Interpolate along x once per grid row that matters, then along y: far cheaper than point by point.
  const cols = new Float32Array((nx + 1) * e.rows);
  for (let i = 0; i <= nx; i++) {
    const x = (f.vx + (f.vw * i) / nx - f.ox) / f.scale;
    const fx = Math.max(0, Math.min(e.cols - 1, (x / 100) * (e.cols - 1)));
    const c = Math.min(e.cols - 2, Math.floor(fx)), t = fx - c;
    for (let r = 0; r < e.rows; r++) cols[r * (nx + 1) + i] = cub(raw(e, c - 1, r), raw(e, c, r), raw(e, c + 1, r), raw(e, c + 2, r), t);
  }
  const at = (i: number, r: number) => cols[Math.max(0, Math.min(e.rows - 1, r)) * (nx + 1) + i]!;
  for (let j = 0; j <= ny; j++) {
    const y = (f.vy + (f.vh * j) / ny - f.oy) / f.scale;
    const fy = Math.max(0, Math.min(e.rows - 1, (y / 100) * (e.rows - 1)));
    const r = Math.min(e.rows - 2, Math.floor(fy)), t = fy - r;
    for (let i = 0; i <= nx; i++) out[j * (nx + 1) + i] = cub(at(i, r - 1), at(i, r), at(i, r + 1), at(i, r + 2), t);
  }
  return out;
}

/* ---------- shading ---------- */

type RGB = [number, number, number];
const PALETTE: Record<"light" | "dark", { low: RGB; mid: RGB; high: RGB; shadow: RGB; lit: RGB; dark: number; bright: number }> = {
  light: { low: [220, 228, 208], mid: [245, 240, 226], high: [240, 224, 198], shadow: [146, 129, 106], lit: [255, 253, 247], dark: 0.6, bright: 0.7 },
  dark: { low: [33, 43, 38], mid: [41, 38, 33], high: [60, 48, 36], shadow: [13, 12, 10], lit: [112, 100, 82], dark: 0.72, bright: 0.66 },
};

/** Calm water for sheets drawn on real geography, where ground at or below nought is sea. */
const SEA: Record<"light" | "dark", RGB> = { light: [203, 215, 222], dark: [27, 36, 44] };

function shade(e: Elevation, f: Frame, theme: "light" | "dark", sea = false, gain = 1): string {
  if (typeof document === "undefined") return "";
  const W = 880, H = Math.max(2, Math.round((W * f.vh) / f.vw));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const hs = field(e, f, W, H);
  const { min, max, zf } = stats(e);
  const span = Math.max(1, max - min);
  const pal = PALETTE[theme];
  // Map units per pixel, so slope is measured on the ground and not on the screen.
  const k = (zf * W * f.scale) / f.vw;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const L: RGB = [-0.5, -0.5, Math.SQRT1_2];
  const stride = W + 1;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const o = j * stride + i;
      const h = hs[o]!;
      const gx = (hs[o + 1]! - h) * k, gy = (hs[o + stride]! - h) * k;
      const len = Math.sqrt(gx * gx + gy * gy + 1);
      const lit = (-gx * L[0] - gy * L[1] + L[2]) / len - Math.SQRT1_2;
      const steep = 1 - 1 / len;
      const t = (h - min) / span;
      const [a, b, u] = t < 0.42 ? [pal.low, pal.mid, t / 0.42] : [pal.mid, pal.high, (t - 0.42) / 0.58];
      // Shadow on slopes turned from the light, a touch more on any steep ground; a soft light on the lit side.
      const sh = (lit < 0 ? Math.min(1, -lit / 0.55) * pal.dark + steep * 0.12 : steep * 0.16) * gain;
      const hi = (lit > 0 ? Math.min(1, lit / 0.26) * pal.bright : 0) * gain;
      const p = (j * W + i) * 4;
      if (sea && h <= 0) {
        d[p] = SEA[theme][0]; d[p + 1] = SEA[theme][1]; d[p + 2] = SEA[theme][2]; d[p + 3] = 255;
        continue;
      }
      for (let c = 0; c < 3; c++) {
        let v = a[c]! + (b[c]! - a[c]!) * u;
        v += (pal.lit[c]! - v) * hi;
        v += (pal.shadow[c]! - v) * Math.min(0.8, sh);
        d[p + c] = v;
      }
      d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/* ---------- contours ---------- */

const INTERVALS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

function trace(hs: Float32Array, nx: number, ny: number, level: number): Pt[][] {
  const stride = nx + 1;
  // Each crossing sits on a lattice edge; two per cell make a segment.
  const links = new Map<number, number[]>();
  const pts = new Map<number, Pt>();
  const link = (a: number, b: number) => {
    (links.get(a) ?? links.set(a, []).get(a)!).push(b);
    (links.get(b) ?? links.set(b, []).get(b)!).push(a);
  };
  const edge = (i: number, j: number, vertical: boolean): number => {
    const key = (j * stride + i) * 2 + (vertical ? 1 : 0);
    if (!pts.has(key)) {
      const h0 = hs[j * stride + i]!, h1 = vertical ? hs[(j + 1) * stride + i]! : hs[j * stride + i + 1]!;
      const t = Math.max(0, Math.min(1, (level - h0) / (h1 - h0 || 1e-9)));
      pts.set(key, vertical ? [i, j + t] : [i + t, j]);
    }
    return key;
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = hs[j * stride + i]! >= level, b = hs[j * stride + i + 1]! >= level;
      const c = hs[(j + 1) * stride + i + 1]! >= level, d = hs[(j + 1) * stride + i]! >= level;
      const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top = () => edge(i, j, false), bottom = () => edge(i, j + 1, false), left = () => edge(i, j, true), right = () => edge(i + 1, j, true);
      switch (code) {
        case 1: case 14: link(left(), bottom()); break;
        case 2: case 13: link(bottom(), right()); break;
        case 3: case 12: link(left(), right()); break;
        case 4: case 11: link(top(), right()); break;
        case 6: case 9: link(top(), bottom()); break;
        case 7: case 8: link(top(), left()); break;
        case 5: case 10: {
          const mid = (hs[j * stride + i]! + hs[j * stride + i + 1]! + hs[(j + 1) * stride + i + 1]! + hs[(j + 1) * stride + i]!) / 4 >= level;
          if ((code === 5) === mid) { link(top(), left()); link(bottom(), right()); }
          else { link(top(), right()); link(left(), bottom()); }
          break;
        }
      }
    }
  }
  const used = new Set<string>();
  const seg = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const lines: Pt[][] = [];
  const run = (start: number): number[] => {
    const keys = [start];
    let at = start;
    for (;;) {
      const next = (links.get(at) ?? []).find((n) => !used.has(seg(at, n)));
      if (next === undefined) break;
      used.add(seg(at, next));
      keys.push(next);
      at = next;
    }
    return keys;
  };
  // Open lines start at loose ends (the edge of the sheet); what is left over is closed rings.
  for (const [key, to] of links) if (to.length === 1) { const keys = run(key); if (keys.length > 1) lines.push(keys.map((q) => pts.get(q)!)); }
  for (const key of links.keys()) { const keys = run(key); if (keys.length > 2) lines.push(keys.map((q) => pts.get(q)!)); }
  return lines;
}

/** A soft line through the middles of the traced steps, so no corner of the lattice shows. */
function softPath(line: Pt[]): string {
  const n = line.length;
  const closed = n > 3 && line[0]![0] === line[n - 1]![0] && line[0]![1] === line[n - 1]![1];
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (n < 3) return `M ${n1(line[0]![0])} ${n1(line[0]![1])} L ${n1(line[n - 1]![0])} ${n1(line[n - 1]![1])} `;
  let d: string;
  if (closed) {
    const m = mid(line[0]!, line[1]!);
    d = `M ${n1(m[0])} ${n1(m[1])} `;
    for (let i = 1; i < n; i++) {
      const p = line[i]!, q = mid(p, line[i + 1 < n ? i + 1 : 1]!);
      d += `Q ${n1(p[0])} ${n1(p[1])} ${n1(q[0])} ${n1(q[1])} `;
    }
    return d + "Z ";
  }
  d = `M ${n1(line[0]![0])} ${n1(line[0]![1])} `;
  for (let i = 1; i < n - 1; i++) {
    const p = line[i]!, q = i === n - 2 ? line[n - 1]! : mid(p, line[i + 1]!);
    d += `Q ${n1(p[0])} ${n1(p[1])} ${n1(q[0])} ${n1(q[1])} `;
  }
  return d;
}

function lengthOf(line: Pt[]): number {
  let l = 0;
  for (let i = 1; i < line.length; i++) l += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
  return l;
}

function contours(e: Elevation, f: Frame, whole: boolean, busy: Box[]): Omit<Relief, "image"> {
  const cell = 0.55;
  const nx = Math.round(f.vw / cell), ny = Math.round(f.vh / cell);
  const hs = field(e, f, nx, ny);
  let lo = Infinity, hi = -Infinity;
  for (const h of hs) { if (h < lo) lo = h; if (h > hi) hi = h; }
  const { min, max } = stats(e);
  const want = whole ? 15 : 14;
  const interval = INTERVALS.find((iv) => (hi - lo) / iv <= want) ?? 1000;
  const indexEvery = interval === 25 || interval === 250 ? 4 : 5;
  const toView = (p: Pt): Pt => [f.vx + (p[0] * f.vw) / nx, f.vy + (p[1] * f.vh) / ny];
  let plain = "", heavy = "";
  const labels: ContourLabel[] = [];
  const taken: Box[] = [];
  const hit = (b: Box, list: Box[], pad: number) => list.some((t) => b.x0 < t.x1 + pad && b.x1 > t.x0 - pad && b.y0 < t.y1 + pad && b.y1 > t.y0 - pad);
  for (let level = Math.ceil((lo + 0.01) / interval) * interval; level < hi; level += interval) {
    const isIndex = Math.round(level / interval) % indexEvery === 0;
    let named = 0;
    const lines = trace(hs, nx, ny, level).map((l) => l.map(toView)).sort((a, b) => b.length - a.length);
    for (const line of lines) {
      const len = lengthOf(line);
      if (len < 2.2) continue; // specks
      if (isIndex) heavy += softPath(line); else plain += softPath(line);
      // A few heights along the heavier lines, where the line runs fairly straight and nothing else is written.
      if (!isIndex || len < 22 || named >= 2 || labels.length >= (whole ? 9 : 7)) continue;
      const text = String(Math.round(level));
      const w = text.length * 1.0 + 0.6;
      for (const fr of [0.5, 0.32, 0.68, 0.2, 0.8, 0.41, 0.59]) {
        const i = Math.round(fr * (line.length - 1));
        const a = line[Math.max(0, i - 4)]!, b = line[Math.min(line.length - 1, i + 4)]!, p = line[i]!;
        const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (chord < 2.6) continue; // too sharp a bend to write along
        let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
        if (angle > 90) angle -= 180;
        if (angle <= -90) angle += 180;
        const r = w / 2 + 0.2;
        const box: Box = { x0: p[0] - r, y0: p[1] - r, x1: p[0] + r, y1: p[1] + r };
        if (box.x0 < f.vx + 3 || box.y0 < f.vy + 3 || box.x1 > f.vx + f.vw - 3 || box.y1 > f.vy + f.vh - 3) continue;
        if (hit(box, busy, 0.6) || hit(box, taken, 9)) continue;
        taken.push(box);
        labels.push({ x: p[0], y: p[1], angle, text });
        named++;
        break;
      }
    }
  }
  return { contours: plain, index: heavy, labels, interval, indexEvery, min, max };
}

/* ---------- once per map, view and theme ---------- */

const signatures = new WeakMap<Elevation, string>();
function signature(e: Elevation): string {
  let s = signatures.get(e);
  if (!s) {
    let sum = 0;
    const step = Math.max(1, Math.floor(e.heights.length / 997));
    for (let i = 0; i < e.heights.length; i += step) sum = (sum * 31 + Math.round((e.heights[i] ?? 0) * 10)) % 2147483647;
    s = `${e.cols}x${e.rows}:${e.heights.length}:${sum}`;
    signatures.set(e, s);
  }
  return s;
}

const images = new Map<string, string>();
const lines = new Map<string, Omit<Relief, "image">>();
function keep<T>(cache: Map<string, T>, key: string, make: () => T): T {
  const had = cache.get(key);
  if (had !== undefined) return had;
  const made = make();
  cache.set(key, made);
  if (cache.size > 8) cache.delete(cache.keys().next().value!);
  return made;
}

/**
 * Shading only, for a sheet at the scale of a country: no contours. The picture is the whole grid,
 * square; the caller stretches it across its own frame. With `sea`, ground at or below
 * nought is painted as water; without, it is painted as the lowest land (for a caller that clips to a coast).
 */
export function buildShade(e: Elevation, theme: "light" | "dark", sea: boolean): string {
  const whole: Frame = { vx: 0, vy: 0, vw: 100, vh: 100, scale: 1, ox: 0, oy: 0 };
  return keep(images, `geo|${signature(e)}|${theme}|${sea}`, () => shade(e, whole, theme, sea, 0.62));
}
export const SEA_COLOUR = { light: `rgb(${SEA.light.join(",")})`, dark: `rgb(${SEA.dark.join(",")})` };

export function validElevation(e: MapSketch["elevation"] | undefined): e is Elevation {
  return !!e && e.cols >= 2 && e.rows >= 2 && e.heights.length >= e.cols * e.rows;
}

/**
 * The relief for one view of the map. Pictures and lines are kept, so a redraw with the same
 * map, frame and theme (every keystroke elsewhere on the page) costs nothing.
 */
export function buildRelief(e: Elevation, f: Frame, whole: boolean, theme: "light" | "dark", busy: Box[]): Relief {
  const frameKey = `${signature(e)}|${[f.vx, f.vy, f.vw, f.vh, f.scale, f.ox, f.oy].map((v) => v.toFixed(3)).join(",")}`;
  const busyKey = busy.map((b) => `${Math.round(b.x0)},${Math.round(b.y0)},${Math.round(b.x1)},${Math.round(b.y1)}`).join(";");
  const image = keep(images, `${frameKey}|${theme}`, () => shade(e, f, theme));
  const rest = keep(lines, `${frameKey}|${whole}|${busyKey}`, () => contours(e, f, whole, busy));
  return { image, ...rest };
}

/* ---------- what the ground is like at a point ---------- */

const FACING = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];

/** "about 780 m, rolling upland": the height and the kind of ground at a point of the sheet. */
export function groundAt(e: Elevation, x: number, y: number): { metres: number; kind: string; words: string } {
  const { min, max, zf } = stats(e);
  const h = heightAt(e, x, y);
  const u = 0.8;
  const gx = (heightAt(e, x + u, y) - heightAt(e, x - u, y)) / (2 * u);
  const gy = (heightAt(e, x, y + u) - heightAt(e, x, y - u)) / (2 * u);
  const slope = Math.hypot(gx, gy) * zf;
  const span = Math.max(1, max - min);
  const t = (h - min) / span;
  // How the point stands against the ground around it.
  let ring = 0;
  for (let k = 0; k < 8; k++) ring += heightAt(e, x + Math.cos((k * Math.PI) / 4) * 3.2, y + Math.sin((k * Math.PI) / 4) * 3.2);
  const stand = (h - ring / 8) / span;
  // Downhill is against the gradient; screen y runs south.
  const facing = FACING[((Math.round(Math.atan2(-gy, -gx) / (Math.PI / 4)) % 8) + 8) % 8]!;
  let kind: string;
  if (stand > 0.035) kind = slope < 0.45 ? (t > 0.6 ? "a summit or high crest" : "a rise or the crest of a spur") : "a spur, falling away steeply";
  else if (stand < -0.035) kind = t < 0.25 ? "valley bottom" : "a hollow or gully";
  else if (slope < 0.22) kind = t < 0.18 ? "level valley floor" : t > 0.6 ? "high, fairly level ground" : "fairly level ground";
  else if (slope > 1.15) kind = `steep slope, falling to the ${facing}`;
  else if (slope > 0.6) kind = `marked slope, falling to the ${facing}`;
  else kind = t > 0.5 ? "rolling upland" : t < 0.2 ? `gentle slope above the valley floor, falling to the ${facing}` : `gentle slope, falling to the ${facing}`;
  const metres = Math.round(h / 10) * 10;
  return { metres, kind, words: `about ${metres.toLocaleString("en-GB")} m, ${kind}` };
}

/* ---------- drawn water ---------- */

/** A line that swells from one end to the other, as a closed outline: thin at the spring, wider at the mouth. */
export function taperPath(dense: Pt[], w0: number, w1: number): string {
  if (dense.length < 2) return "";
  const left: Pt[] = [], right: Pt[] = [];
  let total = 0;
  const seg: number[] = [0];
  for (let i = 1; i < dense.length; i++) { total += Math.hypot(dense[i]![0] - dense[i - 1]![0], dense[i]![1] - dense[i - 1]![1]); seg.push(total); }
  for (let i = 0; i < dense.length; i++) {
    const a = dense[Math.max(0, i - 1)]!, b = dense[Math.min(dense.length - 1, i + 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    const w = (w0 + (w1 - w0) * Math.sqrt(seg[i]! / (total || 1))) / 2;
    left.push([dense[i]![0] + nx * w, dense[i]![1] + ny * w]);
    right.push([dense[i]![0] - nx * w, dense[i]![1] - ny * w]);
  }
  const all = [...left, ...right.reverse()];
  return `M ${all.map((p) => `${n1(p[0])} ${n1(p[1])}`).join(" L ")} Z`;
}
