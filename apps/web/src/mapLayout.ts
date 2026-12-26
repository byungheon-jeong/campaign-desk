/**
 * Layout for the sketch map: framing (close or whole), grouping of markers that share a place,
 * and a simple deterministic label placement. Pure functions, no React.
 * "View units" are SVG user units: the map is always 100 wide; text sizes are constant in them.
 */
import type { MapMarker, PlayerView, Place } from "@desk/contracts";
import { ageShort, ageWords } from "./words.ts";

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
  riverLabels: { id: string; text: Label }[];
  notes: Label[];
  north: Pt;
  here?: Pt;
}

export const CLOSE_RADIUS = 20;
const MK_W = 4.6;
const MK_H = 3;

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

/** Where a crossing route meets the river: the true intersection, else a ford or bridge end, else the middle. */
export function crossingPoint(from: Place, to: Place, rivers: PlayerView["map"]["rivers"]): Pt {
  const a: Pt = [from.x, from.y];
  const b: Pt = [to.x, to.y];
  for (const end of [from, to]) if (end.kind === "ford" || end.kind === "bridge") return [end.x, end.y];
  for (const river of rivers) {
    for (let i = 0; i < river.points.length - 1; i++) {
      const hit = intersect(a, b, river.points[i]!, river.points[i + 1]!);
      if (hit) return hit;
    }
  }
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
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
    const [sx, sy] = crossingPoint(a, b, view.map.rivers);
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
      const box = around(it.ax + dx, it.ay + dy, MK_W / 2 + 0.5, MK_H / 2 + 0.5);
      let cost = overlap(box, bounds) < (MK_W + 1) * (MK_H + 1) - 0.01 ? 50 : 0;
      for (const s of solid) if (s.key !== mine) cost += overlap(box, s.box);
      if (cost < bestCost) { best = [dx, dy]; bestCost = cost; }
      if (cost === 0) break;
    }
    it.cx = it.ax + best[0];
    it.cy = it.ay + best[1];
    const mkBox = around(it.cx, it.cy, MK_W / 2 + 0.4, MK_H / 2 + 0.4);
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
    const text = placeAny(around(it.cx, it.cy, MK_W / 2 + 0.3, MK_H / 2 + 0.3), wordings, { key: `mk:${it.id}`, required: mode === "close" });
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
  for (const it of items) {
    for (const m of it.markers) {
      if (m.kind !== "stale" || m.driftRadius <= 0) continue;
      const r = m.driftRadius * scale;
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

  return { mode, W, H, scale, project, inFrame, items, places, off, drifts, riverLabels, notes, north, here: hereView?.pt };
}
