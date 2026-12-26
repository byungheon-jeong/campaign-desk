/**
 * Layout for the sketch map: framing (close or whole), grouping of markers that share a place,
 * and a simple deterministic label placement. Pure functions, no React.
 * "View units" are SVG user units: the map is always 100 wide; text sizes are constant in them.
 */
import type { MapMarker, PlayerView, Place } from "@desk/contracts";
import { iconSize } from "./components/UnitIcon.tsx";
import { ageShort, ageWords, tierOf } from "./words.ts";
import { buildTerrain, inside, spline, type TerrainFeature, type TerrainShape } from "./terrain.ts";

export type Pt = [number, number];
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface Line { text: string; size: number; bold?: boolean; cls?: string }
export interface Label {
  x: number;
  anchor: "start" | "end";
  /** Baseline of each line. */
  ys: number[];
  lines: Line[];
  box: Box;
  /** No free spot was found: shown only on hover or when selected. */
  hidden: boolean;
}

/** A quiet name on the ground itself: may run along a ridge or a valley. */
export interface GroundLabel { x: number; y: number; angle: number; text: string; size: number; spacing: number; box: Box; hidden: boolean }

export interface MarkerItem {
  id: string;
  /** More than one marker means a grouped own force. */
  markers: MapMarker[];
  label: string;
  strength?: string;
  /** Schematic position. */
  sx: number;
  sy: number;
  /** Where the place is, in view units. */
  ax: number;
  ay: number;
  /** Where the marker box is drawn. */
  cx: number;
  cy: number;
  inFrame: boolean;
  text?: Label;
}
export interface PlaceItem { place: Place; x: number; y: number; isHere: boolean; text: Label }
export interface OffItem { item: MarkerItem; direction: string; line: string; ax: number; ay: number; angle: number; alongY: boolean; text?: Label }
export interface DriftItem { marker: MapMarker; x: number; y: number; r: number; ringOnly: boolean }
/** Where a formation could have got to since the last word: one path of smoothed outlines, in view units. */
export interface AreaItem { marker: MapMarker; d: string }
export interface Layout {
  mode: "close" | "whole";
  W: number;
  H: number;
  scale: number;
  project: (x: number, y: number) => Pt;
  inFrame: (p: Pt) => boolean;
  items: MarkerItem[];
  places: PlaceItem[];
  off: OffItem[];
  drifts: DriftItem[];
  areas: AreaItem[];
  riverLabels: { id: string; text: Label }[];
  notes: Label[];
  terrain: TerrainShape[];
  terrainLabels: { id: string; label: GroundLabel }[];
  bankLabels: GroundLabel[];
  north: Pt;
  here?: Pt;
  /** Offset of the sheet in view units: view = map * scale + (ox, oy). */
  ox: number;
  oy: number;
  /** True when the map carries an elevation grid: relief is drawn from it, not from the terrain outlines. */
  surveyed: boolean;
  /** Everything already written or standing on the sheet, for anything added later to keep off. */
  busy: Box[];
}

export const CLOSE_RADIUS = 20;
const MK_W = 4.6;
const MK_H = 3;
/** The counter's own footprint, pips and all: half-width, and how far it reaches above and below its centre. */
function footprint(m: MapMarker | undefined): { hw: number; up: number; down: number } {
  const s = iconSize(m?.echelon ?? "brigade");
  return { hw: s.w / 2, up: s.top, down: s.h / 2 };
}
const boxOf = (cx: number, cy: number, m: MapMarker | undefined, pad: number): Box => {
  const f = footprint(m);
  return { x0: cx - f.hw - pad, y0: cy - f.up - pad, x1: cx + f.hw + pad, y1: cy + f.down + pad };
};

/** Corner-cutting on a closed ring: each round halves the staircase. */
function chaikin(ring: Pt[], rounds: number): Pt[] {
  let pts = ring;
  for (let r = 0; r < rounds; r++) {
    const out: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    pts = out;
  }
  return pts;
}

/** Rough width of a run of text, in units of the font size. */
function textWidth(text: string, size: number, bold?: boolean): number {
  let em = 0;
  for (const ch of text) {
    if ("iljtf.,:;'’!|· ".includes(ch)) em += 0.3;
    else if ("mwMW".includes(ch)) em += 0.84;
    else if (ch >= "A" && ch <= "Z") em += 0.68;
    else if (ch >= "0" && ch <= "9") em += 0.58;
    else em += 0.54;
  }
  return em * size * (bold ? 1.03 : 0.97);
}

function overlap(a: Box, b: Box, pad = 0): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + pad;
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + pad;
  return w > 0 && h > 0 ? w * h : 0;
}
const around = (x: number, y: number, rx: number, ry = rx): Box => ({ x0: x - rx, y0: y - ry, x1: x + rx, y1: y + ry });

function intersect(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r: Pt = [b[0] - a[0], b[1] - a[1]];
  const s: Pt = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

/** The line a route takes on the sheet: straight, or winding through its waypoints. */
export function routeRun(from: Place, to: Place, path?: Pt[]): Pt[] {
  const ends: Pt[] = [[from.x, from.y], ...(path ?? []), [to.x, to.y]];
  return ends.length > 2 ? spline(ends, false, 8) : ends;
}

/**
 * Where a crossing route meets the river, and which way the route runs there (degrees):
 * a ford or bridge end, else the true intersection, else the middle.
 */
export function crossingAt(from: Place, to: Place, rivers: PlayerView["map"]["rivers"], path?: Pt[]): { p: Pt; angle: number } {
  const run = routeRun(from, to, path);
  const deg = (a: Pt, b: Pt) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (from.kind === "ford" || from.kind === "bridge") return { p: [from.x, from.y], angle: deg(run[0]!, run[1]!) };
  if (to.kind === "ford" || to.kind === "bridge") return { p: [to.x, to.y], angle: deg(run[run.length - 2]!, run[run.length - 1]!) };
  for (const river of rivers) {
    // With waypoints the route is drawn curved, so it is met against the river as drawn.
    const water = path?.length ? spline(river.points as Pt[], false, 8) : (river.points as Pt[]);
    for (let k = 0; k < run.length - 1; k++) {
      for (let i = 0; i < water.length - 1; i++) {
        const hit = intersect(run[k]!, run[k + 1]!, water[i]!, water[i + 1]!);
        if (hit) return { p: hit, angle: deg(run[k]!, run[k + 1]!) };
      }
    }
  }
  const a = run[0]!, b = run[run.length - 1]!;
  return { p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], angle: deg(a, b) };
}

export function crossingPoint(from: Place, to: Place, rivers: PlayerView["map"]["rivers"], path?: Pt[]): Pt {
  return crossingAt(from, to, rivers, path).p;
}

/** Break a long label at the space nearest its middle. */
function wrap(line: Line): Line[] {
  let cut = -1;
  for (let i = 0; i < line.text.length; i++) {
    if (line.text[i] === " " && line.text[i + 1] !== "·" && Math.abs(i - line.text.length / 2) < Math.abs(cut - line.text.length / 2)) cut = i;
  }
  if (cut < 0 || line.text.length < 18) return [line];
  return [{ ...line, text: line.text.slice(0, cut) }, { ...line, text: line.text.slice(cut + 1) }];
}

export function shortName(name: string): string {
  const rest = name.replace(/^(?:(?:Lord|Sir|Lady|Captain|Major|Colonel|General|Lieutenant|Mr|Mrs|Dr)\.?\s+)+/i, "");
  return rest.split(/\s+/)[0] || name;
}

export function compass(dx: number, dy: number): string {
  const names = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
  const i = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return names[((i % 8) + 8) % 8]!;
}

/** "430 rifles" + "210 horse" + "380 horse" + "50 gunners, 4 guns" → "430 rifles, 590 horse, 4 guns". */
export function combinedStrength(markers: MapMarker[]): string {
  const totals = new Map<string, number>();
  for (const m of markers) {
    for (const piece of (m.strengthText ?? "").split(",")) {
      const hit = /^\s*(?:about\s+)?([\d,]+)\s+(.+?)\s*$/.exec(piece);
      if (!hit) return `${markers.length} units`;
      totals.set(hit[2]!, (totals.get(hit[2]!) ?? 0) + Number(hit[1]!.replace(/,/g, "")));
    }
  }
  if (totals.has("guns")) totals.delete("gunners");
  if (totals.size === 0) return `${markers.length} units`;
  return [...totals].map(([noun, n]) => `${n.toLocaleString("en-GB")} ${noun}`).join(", ");
}

function nearestOnRun(run: Pt[], p: Pt): { d: number; at: number } {
  let best = { d: Infinity, at: 0 };
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i]!, b = run[i + 1]!;
    const vx = b[0] - a[0], vy = b[1] - a[1];
    const len2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len2));
    const d = Math.hypot(a[0] + vx * t - p[0], a[1] + vy * t - p[1]);
    if (d < best.d) best = { d, at: i + t };
  }
  return best;
}

/**
 * A valley that follows a river is drawn along the river's own course, so the water always
 * lies on the valley floor however roughly the two were sketched.
 */
export function seatValleys(terrain: TerrainFeature[], rivers: PlayerView["map"]["rivers"]): TerrainFeature[] {
  return terrain.map((f) => {
    if (f.kind !== "valley") return f;
    for (const r of rivers) {
      const run = r.points as Pt[];
      if (run.length < 2) continue;
      const near = f.points.map((p) => nearestOnRun(run, p as Pt));
      if (near.some((n) => n.d > 8)) continue;
      const lo = Math.min(...near.map((n) => n.at)), hi = Math.max(...near.map((n) => n.at));
      if (hi - lo < 0.2) continue;
      const at = (k: number): Pt => {
        const i = Math.min(run.length - 2, Math.floor(k)), t = k - i;
        return [run[i]![0] + (run[i + 1]![0] - run[i]![0]) * t, run[i]![1] + (run[i + 1]![1] - run[i]![1]) * t];
      };
      const pts: Pt[] = [at(lo)];
      for (let i = Math.floor(lo) + 1; i <= Math.ceil(hi) - 1; i++) pts.push(run[i]!);
      pts.push(at(hi));
      return { ...f, points: pts };
    }
    return f;
  });
}

const AGED: MapMarker["kind"][] = ["own_detached", "reported", "stale", "lost"];

function offLine(m: MapMarker, label: string, direction: string): string {
  const age = ageWords(m.ageHours);
  const what =
    m.kind === "own" ? "with him" :
    m.kind === "seen" ? `seen ${age}` :
    m.kind === "own_detached" ? `last heard from ${age}` :
    m.kind === "lost" ? `lost track of, last reported ${age}` :
    `reported ${age}`;
  return `${label}: ${direction}, off the sketch, ${what}`;
}

export function buildLayout(view: PlayerView, wanted: "close" | "whole"): Layout {
  const placeById = new Map(view.places.map((p) => [p.id, p]));
  const herePlace = placeById.get(view.character.placeId);
  const mode = wanted === "close" && herePlace ? "close" : "whole";

  // ---- markers into items: own units at one place become one ----
  const groups = new Map<string, MapMarker[]>();
  const order: { key: string; m: MapMarker }[] = [];
  for (const m of view.markers) {
    const key = m.kind === "own" ? `own@${m.placeId ?? `${Math.round(m.x)}:${Math.round(m.y)}`}` : m.id;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push({ key, m });
    }
    groups.get(key)!.push(m);
  }
  const hereX = herePlace?.x ?? 50;
  const hereY = herePlace?.y ?? 50;
  const dist = (x: number, y: number) => Math.hypot(x - hereX, y - hereY);

  // ---- frame ----
  let W = 100, H = 100, scale = 1, ox = 0, oy = 0;
  if (mode === "close") {
    H = 88;
    // Always some ground on every side of him, so nothing he stands on is jammed against the edge.
    const xs = [hereX - 6, hereX + 6], ys = [hereY - 6, hereY + 6];
    for (const p of view.places) if (dist(p.x, p.y) <= CLOSE_RADIUS) { xs.push(p.x); ys.push(p.y); }
    for (const m of view.markers) if (dist(m.x, m.y) <= CLOSE_RADIUS) { xs.push(m.x); ys.push(m.y); }
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    const mL = 16, mR = 26, mT = 9, mB = 8;
    const bw = Math.max(bx1 - bx0, 4), bh = Math.max(by1 - by0, 4);
    scale = Math.min((W - mL - mR) / bw, (H - mT - mB) / bh, 7);
    ox = mL + (W - mL - mR - (bx1 - bx0) * scale) / 2 - bx0 * scale;
    oy = mT + (H - mT - mB - (by1 - by0) * scale) / 2 - by0 * scale;
  }
  const project = (x: number, y: number): Pt => [x * scale + ox, y * scale + oy];
  const edge = mode === "close" ? 3 : -3.01;
  const inFrame = (p: Pt) => p[0] >= edge && p[0] <= W - edge && p[1] >= edge && p[1] <= H - edge;
  const bounds: Box = mode === "close" ? { x0: 0.6, y0: 0.6, x1: W - 0.6, y1: H - 0.6 } : { x0: -2.6, y0: -2.6, x1: W + 2.6, y1: H + 2.6 };

  const items: MarkerItem[] = order.map(({ key, m }) => {
    const ms = groups.get(key)!;
    const [ax, ay] = project(m.x, m.y);
    const grouped = ms.length > 1;
    return {
      id: key, markers: ms, sx: m.x, sy: m.y, ax, ay, cx: ax, cy: ay,
      label: grouped ? "The brigade" : m.label,
      strength: grouped ? combinedStrength(ms) : m.strengthText,
      inFrame: inFrame([ax, ay]),
    };
  });
  // Own force first, then nearest first: the nearest get the best spots.
  const ranked = [...items].sort((a, b) =>
    Number(b.markers[0]!.kind === "own") - Number(a.markers[0]!.kind === "own") || dist(a.sx, a.sy) - dist(b.sx, b.sy));

  // ---- fixed things labels and markers must keep off ----
  const north: Pt = [W - 4, mode === "close" ? 6 : 5];
  const solid: { key: string; box: Box }[] = [{ key: "north", box: around(north[0], north[1] + 1, 2, 6) }];
  const visiblePlaces = view.places.map((p) => ({ p, pt: project(p.x, p.y) })).filter(({ pt }) => inFrame(pt));
  for (const { p, pt } of visiblePlaces) {
    const r = p.id === herePlace?.id ? 3.6 : p.kind === "area" ? 0.9 : 1.5;
    solid.push({ key: `place:${p.id}`, box: around(pt[0], pt[1], r) });
  }

  for (const r of view.routes) {
    const a = placeById.get(r.from), b = placeById.get(r.to);
    if (!r.crossing || !a || !b) continue;
    const [sx, sy] = crossingPoint(a, b, view.map.rivers, r.path as Pt[] | undefined);
    const pt = project(sx, sy);
    const end = [a, b].find((e) => e.x === sx && e.y === sy);
    if (inFrame(pt)) solid.push({ key: end ? `place:${end.id}` : `x:${r.id}`, box: around(pt[0], pt[1], 2.1, 1.4) });
  }

  // ---- marker boxes: step aside from each other and from other places' dots ----
  const steps: Pt[] = [[0, -5.4], [0, 5.4], [-6.6, 0], [6.6, 0], [-6.2, -5], [6.2, -5], [-6.2, 5], [6.2, 5], [0, -9.4], [0, 9.4], [-11, 0], [11, 0]];
  for (const it of ranked) {
    if (!it.inFrame) continue;
    const mine = `place:${it.markers[0]!.placeId ?? ""}`;
    let best: Pt = steps[0]!, bestCost = Infinity;
    for (const [dx, dy] of steps) {
      const box = boxOf(it.ax + dx, it.ay + dy, it.markers[0], 0.5);
      let cost = overlap(box, bounds) < (box.x1 - box.x0) * (box.y1 - box.y0) - 0.01 ? 50 : 0;
      for (const s of solid) if (s.key !== mine) cost += overlap(box, s.box);
      if (cost < bestCost) { best = [dx, dy]; bestCost = cost; }
      if (cost === 0) break;
    }
    it.cx = it.ax + best[0];
    it.cy = it.ay + best[1];
    const mkBox = boxOf(it.cx, it.cy, it.markers[0], 0.4);
    if (it.markers.length > 1) { mkBox.x1 += 0.8; mkBox.y0 -= 0.8; }
    solid.push({ key: `mk:${it.id}`, box: mkBox });
  }

  // What lies off the sketch (close view only): a line of words, and an arrow at the edge.
  const off: OffItem[] = [];
  if (mode === "close") {
    const [hx, hy] = project(hereX, hereY);
    for (const it of ranked) {
      if (it.inFrame) continue;
      const dx = it.ax - hx, dy = it.ay - hy;
      const inset = 3.2;
      const tx = dx > 0 ? (W - inset - hx) / dx : dx < 0 ? (inset - hx) / dx : Infinity;
      const ty = dy > 0 ? (H - inset - hy) / dy : dy < 0 ? (inset - hy) / dy : Infinity;
      const t = Math.min(tx, ty);
      const ax = hx + dx * t, ay = hy + dy * t;
      const alongY = tx <= ty;
      const direction = compass(it.sx - hereX, it.sy - hereY);
      const m = it.markers[0]!;
      const o: OffItem = { item: it, direction, line: offLine(m, it.label, direction), ax, ay, angle: (Math.atan2(dy, dx) * 180) / Math.PI, alongY };
      off.push(o);
    }
  }

  // ---- label placement: right, left, above, below, then the corners ----
  const taken: Box[] = [];
  /** Try each wording in turn (fullest first); the first that fits cleanly wins. */
  function placeAny(target: Box, wordings: Line[][], opts: { key: string; required: boolean }): Label {
    for (const lines of wordings) {
      const l = place(target, lines, { ...opts, required: false });
      if (!l.hidden) return l;
    }
    return place(target, wordings[opts.required ? 0 : wordings.length - 1]!, opts);
  }
  function place(target: Box, lines: Line[], opts: { key: string; required: boolean; only?: number[] }): Label {
    const w = Math.max(...lines.map((l) => textWidth(l.text, l.size, l.bold)));
    const lh = lines.map((l) => l.size * 1.22);
    const h = lh.reduce((a, b) => a + b, 0);
    const cx = (target.x0 + target.x1) / 2, cy = (target.y0 + target.y1) / 2;
    const g = 0.9;
    const clampX = (x: number) => Math.max(bounds.x0, Math.min(bounds.x1 - w, x));
    let spots: { x0: number; y0: number; anchor: "start" | "end" }[] = [
      { x0: target.x1 + g, y0: cy - h / 2, anchor: "start" },
      { x0: target.x0 - g - w, y0: cy - h / 2, anchor: "end" },
      { x0: clampX(cx - w / 2), y0: target.y0 - 0.5 - h, anchor: "start" },
      { x0: clampX(cx - w / 2), y0: target.y1 + 0.5, anchor: "start" },
      { x0: target.x1 + g, y0: target.y0 - h + 0.6, anchor: "start" },
      { x0: target.x1 + g, y0: target.y1 - 0.6, anchor: "start" },
      { x0: target.x0 - g - w, y0: target.y0 - h + 0.6, anchor: "end" },
      { x0: target.x0 - g - w, y0: target.y1 - 0.6, anchor: "end" },
      { x0: clampX(target.x0), y0: target.y0 - 0.5 - h, anchor: "start" },
      { x0: clampX(target.x0), y0: target.y1 + 0.5, anchor: "start" },
      { x0: clampX(target.x1 - w), y0: target.y0 - 0.5 - h, anchor: "end" },
      { x0: clampX(target.x1 - w), y0: target.y1 + 0.5, anchor: "end" },
    ];
    if (opts.only) spots = opts.only.map((i) => spots[i]!);
    else {
      // A second ring: a little further out, never back over the thing being named.
      const shift = Math.min(h, 3) + 1.2;
      const up = (sp: (typeof spots)[number]) => ({ ...sp, y0: sp.y0 - shift });
      const down = (sp: (typeof spots)[number]) => ({ ...sp, y0: sp.y0 + shift });
      spots = [...spots, up(spots[0]!), down(spots[0]!), up(spots[1]!), down(spots[1]!), up(spots[2]!), down(spots[3]!)];
    }
    let best = spots[0]!, bestCost = Infinity;
    for (const s of spots) {
      const box: Box = { x0: s.x0, y0: s.y0, x1: s.x0 + w, y1: s.y0 + h };
      let cost = (w * h - overlap(box, bounds)) * 20;
      for (const t of taken) cost += overlap(box, t, 0.5);
      for (const o of solid) if (o.key !== opts.key) cost += overlap(box, o.box, 0.2);
      if (cost < bestCost - 1e-6) { best = s; bestCost = cost; }
      if (cost <= 1e-6) break;
    }
    const hidden = bestCost > 1e-6 && !opts.required;
    if (hidden) best = spots[0]!;
    const box: Box = { x0: best.x0, y0: best.y0, x1: best.x0 + w, y1: best.y0 + h };
    if (!hidden) taken.push(box);
    const ys: number[] = [];
    let y = best.y0;
    lines.forEach((l, i) => { ys.push(y + l.size * 0.92); y += lh[i]!; });
    return { x: best.anchor === "start" ? box.x0 : box.x1, anchor: best.anchor, ys, lines, box, hidden };
  }

  // 1. Where he is.
  const places: PlaceItem[] = [];
  const hereView = herePlace ? visiblePlaces.find(({ p }) => p.id === herePlace.id) : undefined;
  const who = shortName(view.character.name);
  if (hereView && herePlace) {
    const text = place(around(hereView.pt[0], hereView.pt[1], 3.6), [
      { text: `${who} is here`, size: 2.5, bold: true, cls: "here-label" },
      { text: herePlace.name, size: 2.2 },
    ], { key: `place:${herePlace.id}`, required: true });
    places.push({ place: herePlace, x: hereView.pt[0], y: hereView.pt[1], isHere: true, text });
  }

  // 2. Markers.
  for (const it of ranked) {
    if (!it.inFrame) continue;
    const m = it.markers[0]!;
    const aged = AGED.includes(m.kind);
    const name: Line = { text: it.label, size: 2.3, bold: true };
    const strength = it.strength && it.strength.length <= 30 ? it.strength : "";
    const second = [strength, aged ? (m.ageHours < 0.75 ? "just now" : `${ageShort(m.ageHours)} ago`) : ""].filter(Boolean).join(" · ");
    const full: Line[] = second ? [name, { text: second, size: 2.05, cls: "mk-sub" }] : [name];
    const oneLine: Line[] = [aged ? { ...name, text: `${it.label} · ${ageShort(m.ageHours)}` } : name];
    const wordings = mode === "close" || it.markers.length > 1 ? [full, oneLine, [name]] : [oneLine, wrap(oneLine[0]!), [name]];
    const text = placeAny(boxOf(it.cx, it.cy, it.markers[0], 0.3), wordings, { key: `mk:${it.id}`, required: mode === "close" });
    it.text = text;
  }

  // Edge arrows. Each may slide a little along its edge to find room for itself and its name;
  // failing that, room for the arrow alone, and the line under the map carries the name.
  for (const o of off) {
    const m = o.item.markers[0]!;
    const age = AGED.includes(m.kind) ? ` · ${ageShort(m.ageHours)}` : "";
    const inset = 3.2;
    const at = (k: number): Pt => o.alongY
      ? [o.ax, Math.max(inset, Math.min(H - inset, o.ay + k))]
      : [Math.max(inset, Math.min(W - inset, o.ax + k)), o.ay];
    let bare: Pt | undefined;
    let done = false;
    for (let n = 0; n <= 30 && !done; n++) {
      for (const k of n === 0 ? [0] : [n * 1.1, -n * 1.1]) {
        const [x, y] = at(k);
        const box = around(x, y, 2.2);
        if (taken.some((t) => overlap(box, t, 0.3) > 0) || solid.some((sd) => overlap(box, sd.box, 0.2) > 0)) continue;
        bare ??= [x, y];
        const text = place(box, [{ text: `${o.item.label}${age}`, size: 2, cls: "off-label" }], { key: `off:${o.item.id}`, required: false, only: o.alongY ? [0, 1] : [3, 2, 0, 1] });
        if (text.hidden) continue;
        o.ax = x; o.ay = y; o.text = text; done = true;
        break;
      }
    }
    if (!done && bare) { o.ax = bare[0]; o.ay = bare[1]; }
    solid.push({ key: `off:${o.item.id}`, box: around(o.ax, o.ay, 2.2) });
  }

  // 3. Place names: real places first, vague "areas" last and only if there is room.
  const rank = (p: Place) => (p.kind === "town" || p.kind === "hq" ? 0 : p.kind === "area" ? 2 : 1);
  const named = visiblePlaces.filter(({ p }) => p.id !== herePlace?.id)
    .sort((a, b) => rank(a.p) - rank(b.p) || dist(a.p.x, a.p.y) - dist(b.p.x, b.p.y));
  for (const { p, pt } of named) {
    const r = p.kind === "area" ? 0.9 : 1.5;
    const text = place(around(pt[0], pt[1], r), [{ text: p.name, size: 2.2 }], { key: `place:${p.id}`, required: false });
    places.push({ place: p, x: pt[0], y: pt[1], isHere: false, text });
  }

  // 5. Circles of doubt. A big one, or one centred off the sketch, is only a faint ring.
  const drifts: DriftItem[] = [];
  const areas: AreaItem[] = [];
  const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
  for (const it of items) {
    for (const m of it.markers) {
      // Where the engine has reckoned how far it could have marched, that area is drawn and no ring.
      const rings = (m.driftArea ?? []).filter((r) => r.length >= 3);
      if (rings.length) {
        const d = rings.map((r) => {
          const pts = chaikin(r.map(([x, y]) => project(x, y)), 3);
          return `M ${pts.map((p) => `${n2(p[0])} ${n2(p[1])}`).join(" L ")} Z`;
        }).join(" ");
        areas.push({ marker: m, d });
        continue;
      }
      // Anything he is unsure of has a ring: as wide as it could have moved, or a plain "somewhere about here".
      const unknown = tierOf(m) === "unknown";
      if (!unknown && (m.kind !== "stale" || m.driftRadius <= 0)) continue;
      const r = (m.driftRadius > 0 ? m.driftRadius : 5) * scale;
      drifts.push({ marker: m, x: it.ax, y: it.ay, r, ringOnly: r > 14 || !it.inFrame });
    }
  }

  // 6. River names and the mapmaker's notes, where there is room.
  const riverLabels: Layout["riverLabels"] = [];
  for (const r of view.map.rivers) {
    const pts = r.points.map(([x, y]) => project(x, y)).filter((p) => p[0] > 6 && p[0] < W - 6 && p[1] > 5 && p[1] < H - 5);
    for (const p of pts) {
      const text = place(around(p[0], p[1], 1.4), [{ text: r.name, size: 2.5 }], { key: `river:${r.id}`, required: false, only: [1, 0] });
      if (!text.hidden) { riverLabels.push({ id: r.id, text }); break; }
    }
  }
  const notes: Label[] = [];
  for (const l of view.map.labels) {
    const p = project(l.x, l.y);
    if (!inFrame(p)) continue;
    const w = textWidth(l.text, 2.3);
    const text = place({ x0: p[0] - w / 2, y0: p[1] + 1, x1: p[0] + w / 2, y1: p[1] + 1 }, [{ text: l.text, size: 2.3 }], { key: "note", required: false, only: [2] });
    if (!text.hidden) notes.push(text);
  }

  // 7. The ground: names on the features themselves, and the two banks. Lowest claim on space.
  const e = view.map.elevation;
  const surveyed = !!e && e.cols >= 2 && e.rows >= 2 && e.heights.length >= e.cols * e.rows;
  const terrain = buildTerrain(seatValleys(view.map.terrain ?? [], view.map.rivers), project, scale, surveyed);
  function ground(x: number, y: number, angle: number, text: string, size: number, spacing: number): GroundLabel | null {
    const w = textWidth(text, size) + spacing * text.length, h = size * 1.15;
    const a = (angle * Math.PI) / 180;
    const bw = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)), bh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
    const box: Box = { x0: x - bw / 2, y0: y - bh / 2, x1: x + bw / 2, y1: y + bh / 2 };
    if (box.x0 < bounds.x0 || box.y0 < bounds.y0 || box.x1 > bounds.x1 || box.y1 > bounds.y1) return null;
    if (taken.some((t) => overlap(box, t, 0.4) > 0) || solid.some((o) => overlap(box, o.box, 0.2) > 0)) return null;
    return { x, y, angle, text, size, spacing, box, hidden: false };
  }
  /** Direction of a run at a point, turned so the words never read upside down. */
  const along = (run: Pt[], i: number): { dir: Pt; angle: number } => {
    const a = run[Math.max(0, i - 3)]!, b = run[Math.min(run.length - 1, i + 3)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const dir: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let angle = (Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle <= -90) angle += 180;
    return { dir, angle };
  };
  const FRACTIONS = [0.5, 0.36, 0.64, 0.25, 0.75, 0.15, 0.85, 0.43, 0.57, 0.08, 0.92];
  const terrainLabels: Layout["terrainLabels"] = [];
  const nameRank = (s: TerrainShape) => (s.f.kind === "ridge" || s.f.kind === "high_ground" ? 0 : s.f.kind === "valley" || s.f.kind === "wood" ? 1 : 2);
  for (const s of [...terrain].sort((a, b) => nameRank(a) - nameRank(b))) {
    const name = s.f.name?.trim();
    if (!name) continue;
    // A place of the same name already says it.
    const plain = (t: string) => t.toLowerCase().replace(/^the\s+/, "").trim();
    if (visiblePlaces.some(({ p }) => plain(p.name) === plain(name))) continue;
    const size = s.f.kind === "stream" || s.f.kind === "marsh" ? 1.85 : 2.1;
    const spacing = s.area && s.f.kind !== "marsh" ? 0.18 : 0.06;
    let found: GroundLabel | null = null;
    let fallback: Pt = s.centre, fallbackAngle = 0;
    if (s.area) {
      const spots: Pt[] = [s.centre];
      for (let y = s.box.y0 + 1.5; y < s.box.y1; y += 2.5) for (let x = s.box.x0 + 1.5; x < s.box.x1; x += 3) if (inside([x, y], s.dense)) spots.push([x, y]);
      const d = (p: Pt) => Math.hypot(p[0] - s.centre[0], (p[1] - s.centre[1]) * 1.4);
      spots.sort((a, b) => d(a) - d(b));
      for (const [x, y] of spots) if ((found = ground(x, y, 0, name, size, spacing))) break;
    } else {
      const inBand = s.f.kind === "valley" && s.band >= 9;
      // On a surveyed sheet the name is set along the feature itself: on the crest, or just beside the water.
      const off = surveyed && s.f.kind === "ridge" ? 0 : surveyed && s.f.kind === "valley" ? 2.6
        : inBand ? s.band / 2 - size * 0.85 : s.reach + size * 0.8 + (s.f.kind === "valley" ? 1.4 : 0);
      const mid = along(s.dense, Math.floor(s.dense.length / 2));
      fallback = [s.centre[0] - mid.dir[1] * off, s.centre[1] + mid.dir[0] * off];
      fallbackAngle = mid.angle;
      search: for (const fr of FRACTIONS) {
        const i = Math.round(fr * (s.dense.length - 1));
        const p = s.dense[i]!;
        const { dir, angle } = along(s.dense, i);
        for (const side of [1, -1]) {
          if ((found = ground(p[0] - dir[1] * off * side, p[1] + dir[0] * off * side, angle, name, size, spacing))) break search;
        }
      }
    }
    if (found) taken.push(found.box);
    else if (!inFrame(fallback)) continue;
    terrainLabels.push({ id: s.f.id, label: found ?? { x: fallback[0], y: fallback[1], angle: fallbackAngle, text: name, size, spacing, box: around(fallback[0], fallback[1], 1), hidden: true } });
  }

  // Which bank is which: one small word on each side of the main river.
  const bankLabels: GroundLabel[] = [];
  const mainRiver = view.map.rivers[0];
  if (mainRiver && mainRiver.points.length >= 2) {
    const run = spline(mainRiver.points.map(([x, y]) => project(x, y)), false, 10);
    const a = run[0]!, b = run[run.length - 1]!;
    const upright = Math.abs(b[1] - a[1]) >= Math.abs(b[0] - a[0]);
    const floor = terrain.find((s) => s.f.kind === "valley")?.band ?? 3;
    const size = 1.75, spacing = 0.3;
    for (const side of [1, -1]) {
      const text = upright ? (side > 0 ? "EAST BANK" : "WEST BANK") : side > 0 ? "SOUTH BANK" : "NORTH BANK";
      const w = textWidth(text, size) + spacing * text.length;
      for (const fr of [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78, 0.45, 0.55, 0.35, 0.65, 0.14, 0.86]) {
        const p = run[Math.round(fr * (run.length - 1))]!;
        if (!inFrame(p)) continue;
        const gap = floor / 2 + 1.8;
        const l = upright ? ground(p[0] + side * (gap + w / 2), p[1], 0, text, size, spacing) : ground(p[0], p[1] + side * (gap + size * 0.6), 0, text, size, spacing);
        if (l) { taken.push(l.box); bankLabels.push(l); break; }
      }
    }
  }

  const busy = [...taken, ...solid.map((sd) => sd.box)];
  return { mode, W, H, scale, project, inFrame, items, places, off, drifts, areas, riverLabels, notes, terrain, terrainLabels, bankLabels, north, here: hereView?.pt, ox, oy, surveyed, busy };
}
