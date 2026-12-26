/** The operational sheet: the campaign as a whole on real geography, and where each army is heading. Drawn openly. */
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Theatre, TheatreForce } from "@desk/contracts";
import { buildShade, SEA_COLOUR, type Elevation } from "../relief.ts";
import { curve, hits, inRing, isClosed, lengthOf, linePath, projection, textWidth, trim, type Box, type Pt } from "../geo.ts";
import { useTheme } from "../theme.ts";
import { buildControl } from "../control.ts";
import { ECHELONS, ECHELON_WORDS, UnitIcon, iconSize } from "./UnitIcon.tsx";
import { gameTimeWords } from "../words.ts";

type Force = TheatreForce;
type TPlace = Theatre["places"][number];
type Sel = { type: "force" | "place"; id: string } | null;

export const STANCE_WORDS: Record<Force["stance"], string> = {
  advancing: "Advancing", retreating: "Retreating", besieging: "Besieging", besieged: "Besieged", holding: "Holding its ground",
  garrison: "In garrison", forming: "Forming", raiding: "Raiding",
};
const KIND_WORDS: Record<TPlace["kind"], string> = { capital: "Capital", city: "City", fortress: "Fortress", port: "Port", town: "Town", pass: "Pass" };
const HELD_WORDS: Record<TPlace["held"], string> = { allied: "Held by the allies", french: "Held by the French", neutral: "Held by neither", contested: "Contested" };
const SIDE_WORDS: Record<Force["side"], string> = { allied: "Allied", french: "French", neutral: "Neutral" };
const W = 200;

/** A force is drawn ghosted only when the picture of it is doubtful or comes from the character's own stale word. */
const doubtful = (f: Force) => !!f.asOfText || f.certainty === "guess" || f.certainty === "rumour";
const ICON = 1.3;
const MOVING: Array<Force["stance"]> = ["advancing", "retreating", "raiding"];


function PlaceMark({ kind, held }: { kind: TPlace["kind"]; held: TPlace["held"] }) {
  const cls = `pm held-${held}`;
  const split = held === "contested";
  const shape = (extra: string, key?: string): ReactNode => {
    const c = `${cls} ${extra}`;
    switch (kind) {
      case "capital": return <g key={key}><rect className={c} x={-1.7} y={-1.7} width={3.4} height={3.4} /><circle className="pm-pip" r={0.55} /></g>;
      case "fortress": return <path key={key} className={c} d="M 0 -2 L 1.9 -0.6 L 1.2 1.7 L -1.2 1.7 L -1.9 -0.6 Z" />;
      case "port": return <g key={key}><circle className={c} r={1.5} /><path className="pm-line" d="M -2.4 2.3 q 0.6 -0.7 1.2 0 t 1.2 0 t 1.2 0 t 1.2 0" /></g>;
      case "city": return <circle key={key} className={c} r={1.55} />;
      case "pass": return <path key={key} className="pm-line pm-pass" d="M -1.6 -1.5 Q -0.4 0 -1.6 1.5 M 1.6 -1.5 Q 0.4 0 1.6 1.5" />;
      default: return <circle key={key} className={c} r={1.05} />;
    }
  };
  if (!split || kind === "pass") return <>{shape("")}</>;
  // Contested: half in each colour.
  return (
    <>
      <g className="half-a">{shape("held-allied")}</g>
      <g className="half-b">{shape("held-french")}</g>
    </>
  );
}

interface Arrow { id: string; shaft: string; head: string; ghost: boolean; stance: Force["stance"]; side: Force["side"]; pts: Pt[] }
interface Placed { f: Force; p: Pt; c: Pt; ghost: boolean; lines: { text: string; size: number; cls: string }[]; tx: number; ty: number; anchor: "start" | "end" | "middle"; box: Box }

const inside = (b: Theatre["bounds"], lon: number, lat: number) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;

/** The heights of one window of the sheet, drawn finer by sampling between the cells of the whole. */
function cropRelief(r: NonNullable<Theatre["relief"]>, from: Theatre["bounds"], to: Theatre["bounds"], cols = 150, rows = 120): NonNullable<Theatre["relief"]> {
  const heights: number[] = [];
  const at = (c: number, w: number) => r.heights[Math.min(r.rows - 1, Math.max(0, w)) * r.cols + Math.min(r.cols - 1, Math.max(0, c))] ?? 0;
  for (let j = 0; j < rows; j++) {
    const lat = to.north - ((to.north - to.south) * j) / (rows - 1);
    const y = ((from.north - lat) / (from.north - from.south)) * (r.rows - 1), y0 = Math.floor(y), fy = y - y0;
    for (let i = 0; i < cols; i++) {
      const lon = to.west + ((to.east - to.west) * i) / (cols - 1);
      const x = ((lon - from.west) / (from.east - from.west)) * (r.cols - 1), x0 = Math.floor(x), fx = x - x0;
      heights.push(Math.round((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy));
    }
  }
  return { cols, rows, heights, credit: r.credit };
}

export function Operational({ theatre, onTactical }: { theatre: Theatre; onTactical: () => void }) {
  const [sel, setSel] = useState<Sel>(null);
  const inset = theatre.inset;
  // The places inside the enlarged window are named there; on the whole sheet they would only crowd the armies off their ground.
  const whole = useMemo<Theatre>(() => (inset ? { ...theatre, forces: theatre.forces.filter((f) => f.scale !== "inset"), places: theatre.places.filter((p) => !inside(inset.bounds, p.lon, p.lat)) } : theatre), [theatre, inset]);
  const close = useMemo<Theatre | null>(() => {
    if (!inset) return null;
    const b = inset.bounds;
    return {
      ...theatre, title: inset.title, bounds: b,
      forces: theatre.forces.filter((f) => f.scale !== "theatre" && inside(b, f.lon, f.lat)),
      places: theatre.places.filter((p) => inside(b, p.lon, p.lat)),
      labels: theatre.labels.filter((l) => l.kind === "range" && inside(b, l.lon, l.lat)),
      relief: inset.relief ? { ...inset.relief, credit: theatre.relief?.credit ?? "" } : theatre.relief ? cropRelief(theatre.relief, theatre.bounds, b) : undefined,
    };
  }, [theatre, inset]);
  const selForce = sel?.type === "force" ? theatre.forces.find((f) => f.id === sel.id) : undefined;
  const selPlace = sel?.type === "place" ? theatre.places.find((p) => p.id === sel.id) : undefined;
  const pick = (s: Sel) => (e: { stopPropagation(): void }) => { e.stopPropagation(); setSel(s); };
  const anyGhost = !!close && close.forces.some(doubtful);
  const echelons = ECHELONS.filter((e) => theatre.forces.some((f) => f.echelon === e));
  const stances = new Set(theatre.forces.map((f) => f.stance));

  return (
    <div className="op">
      <div className="op-head">
        <h2 className="sheet-title">{theatre.title}</h2>
        <p className="quiet">As things stood on {gameTimeWords(theatre.asOf)}. {theatre.caveat}</p>
      </div>
      <div className="op-body">
        <figure className="op-map">
          <Sheet theatre={whole} sel={sel} setSel={setSel} onTactical={onTactical} frame={inset ? { bounds: inset.bounds, label: `Enlarged below: ${inset.title}` } : undefined} />
          {close && (
            <>
              <h3 className="op-inset-title" id="op-inset">{inset!.title}</h3>
              <Sheet theatre={close} sel={sel} setSel={setSel} onTactical={onTactical} close />
            </>
          )}
          <figcaption className="op-foot">
            <ul className="map-legend op-legend" aria-label="Key">
              <li><svg viewBox="-4 -3 8 6"><rect className="lg own" x={-3.5} y={-2.3} width={7} height={4.6} rx={0.6} /></svg>Allied</li>
              <li><svg viewBox="-4 -3 8 6"><rect className="lg foe" x={-3.5} y={-2.3} width={7} height={4.6} rx={0.6} /></svg>French</li>
              <li><svg viewBox="-4 -3 8 6"><rect className="op-held-key side-allied" x={-3.5} y={-2.3} width={7} height={4.6} /></svg>Held by the allies</li>
              <li><svg viewBox="-4 -3 8 6"><rect className="op-held-key side-french" x={-3.5} y={-2.3} width={7} height={4.6} /></svg>Held by the French</li>
              <li className="legend-break" aria-hidden="true" />
              {echelons.map((e) => (
                <li key={e}><svg viewBox="-4.5 -4.6 9 8" className="op-ui-key side-neutral"><UnitIcon echelon={e} /></svg>{ECHELON_WORDS[e]}</li>
              ))}
              <li className="legend-break" aria-hidden="true" />
              {stances.has("advancing") && <li><svg viewBox="0 -3 16 6" className="op-arrow side-neutral st-advancing"><path className="oa-shaft" d="M 1 0 H 10" /><path className="oa-head" d="M 15 0 L 9.6 -2.9 L 10.4 0 L 9.6 2.9 Z" /></svg>Advancing</li>}
              {stances.has("retreating") && <li><svg viewBox="0 -3 16 6" className="op-arrow side-neutral st-retreating"><path className="oa-shaft" d="M 1 0 H 10" /><path className="oa-head" d="M 15 0 L 9.6 -2.9 L 10.4 0 L 9.6 2.9 Z" /></svg>Retreating</li>}
              {stances.has("raiding") && <li><svg viewBox="0 -3 16 6" className="op-arrow side-neutral st-raiding"><path className="oa-shaft" d="M 1 0 H 11" /><path className="oa-head" d="M 15 0 L 11.4 -1.9 L 12 0 L 11.4 1.9 Z" /></svg>Raiding</li>}
              {stances.has("besieging") && <li><svg viewBox="-6 -6 12 12" className="op-sq"><circle className="op-siege side-neutral" r={4.3} /></svg>Besieging</li>}
              {anyGhost && <li><svg viewBox="-4.5 -4.6 9 8" className="op-ui-key side-neutral"><UnitIcon echelon="corps" state="ghost" /></svg>Less sure (enlarged map only): click it to see how old the word is</li>}
              <li className="legend-break" aria-hidden="true" />
              {(["capital", "city", "fortress", "port", "town", "pass"] as const).filter((k) => theatre.places.some((p) => p.kind === k)).map((k) => (
                <li key={k}><svg viewBox="-3 -3 6 6" className="op-sq op-place"><PlaceMark kind={k} held="neutral" /></svg>{KIND_WORDS[k]}</li>
              ))}
              <li><svg viewBox="-3 -3 6 6" className="op-sq op-place"><circle className="pm held-allied" r={1.8} /></svg><svg viewBox="-3 -3 6 6" className="op-sq op-place"><circle className="pm held-french" r={1.8} /></svg>Who holds it</li>
              <li><svg viewBox="-6 -4 12 8"><rect className="of-frame" x={-5} y={-3} width={10} height={6} rx={0.6} /></svg>The tactical sheet</li>
            </ul>
            {theatre.relief?.credit && <span className="op-credit">{theatre.relief.credit}</span>}
          </figcaption>
        </figure>

        <aside className="op-side">
          <div className="op-info" aria-live="polite">
            {selForce && (
              <>
                <strong className={`side-${selForce.side} of-info-name`}>{selForce.name}</strong> <span className="tag">{STANCE_WORDS[selForce.stance]}</span>
                <div>{[selForce.commander, selForce.strengthText].filter(Boolean).join(", ")}.</div>
                <p>{selForce.note}</p>
                {doubtful(selForce) && <p className="asof">{selForce.asOfText ? `${selForce.asOfText.replace(/[.\s]+$/, "")}.` : `Not sure: ${selForce.certainty}.`}{selForce.tacticalUnitIds.length > 0 ? " The tactical sheet shows what he knows of it." : ""}</p>}
              </>
            )}
            {selPlace && (
              <>
                <strong>{selPlace.name}</strong> <span className="tag">{KIND_WORDS[selPlace.kind]}</span>
                <div>{HELD_WORDS[selPlace.held]}.</div>
                {selPlace.note && <p>{selPlace.note}</p>}
              </>
            )}
            {!sel && <span className="quiet">Click an army or a place to read about it. The frame marks the ground of the tactical sheet.</span>}
          </div>
          {(["allied", "french", "neutral"] as const).map((side) => {
            const fs = theatre.forces.filter((f) => f.side === side);
            if (!fs.length) return null;
            return (
              <section key={side} className={`op-list side-${side}`}>
                <h3>{SIDE_WORDS[side]}</h3>
                <ul>
                  {fs.map((f) => (
                    <li key={f.id}>
                      <button type="button" className={doubtful(f) ? "ghost" : ""} aria-pressed={sel?.type === "force" && sel.id === f.id} onClick={pick({ type: "force", id: f.id })}>
                        <span className="ol-name">{f.name}</span>
                        <span className="ol-what">{STANCE_WORDS[f.stance]} · {f.strengthText}</span>
                        {doubtful(f) && <span className="ol-asof">{f.asOfText ?? `Not sure: ${f.certainty}`}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </aside>
      </div>
    </div>
  );
}

interface SheetProps { theatre: Theatre; sel: Sel; setSel: (s: Sel) => void; onTactical: () => void; close?: boolean; frame?: { bounds: Theatre["bounds"]; label: string } }

/** One drawing of the sheet: the whole of it, or the enlarged window. */
function Sheet({ theatre, sel, setSel, onTactical, close = false, frame }: SheetProps) {
  const theme = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const proj = useMemo(() => projection(theatre.bounds, W), [theatre.bounds]);
  const { H, to } = proj;
  const ll = (p: readonly [number, number]): Pt => to(p[0], p[1]);

  /* ---- ground ---- */
  const ground = useMemo(() => {
    const rings = theatre.coast.filter(isClosed);
    const r = theatre.relief;
    if (!r || r.cols < 2 || r.rows < 2 || r.heights.length < r.cols * r.rows) return { elev: null as Elevation | null, byCoast: rings.length > 0, rings };
    // Does the coast enclose the land the heights show? Then the coast cuts the picture; otherwise the heights do.
    let land = 0, within = 0;
    const b = theatre.bounds;
    for (let row = 0; row < r.rows; row += 2) {
      for (let col = 0; col < r.cols; col += 2) {
        if ((r.heights[row * r.cols + col] ?? 0) <= 0) continue;
        land++;
        const lon = b.west + ((b.east - b.west) * col) / (r.cols - 1), lat = b.north - ((b.north - b.south) * row) / (r.rows - 1);
        if (rings.some((ring) => inRing(ring, lon, lat))) within++;
      }
    }
    const elev = { cols: r.cols, rows: r.rows, heights: r.heights.map((h) => (h <= 0 ? -30 : h)), caveat: "", spots: [] } as Elevation;
    return { elev, byCoast: rings.length > 0 && land > 0 && within / land >= 0.9, rings };
  }, [theatre.relief, theatre.coast, theatre.bounds]);
  const image = useMemo(() => (ground.elev ? buildShade(ground.elev, theme, !ground.byCoast) : ""), [ground, theme]);
  const control = useMemo(() => buildControl(theatre, theatre.bounds, theme), [theatre, theme]);
  /** Doubt is drawn only on the enlarged window, where it is tied to what the character knows. */
  const ghostly = (f: Force) => close && doubtful(f);
  const landPath = useMemo(() => ground.rings.map((ring) => linePath(ring.map(ll), true)).join(" "), [ground.rings, proj]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- arrows, then where everything is written ---- */
  const lay = useMemo(() => {
    const taken: { key: string; box: Box }[] = [];
    const around = (x: number, y: number, rx: number, ry: number): Box => ({ x0: x - rx, y0: y - ry, x1: x + rx, y1: y + ry });
    const free = (b: Box, own: string | string[], pad = 0.4) =>
      b.x0 > 1 && b.y0 > 1 && b.x1 < W - 1 && b.y1 < H - 1 && !taken.some((t) => (typeof own === "string" ? t.key !== own : !own.includes(t.key)) && hits(b, t.box, pad));

    const placePts = theatre.places.map((pl) => ({ pl, p: to(pl.lon, pl.lat) }));
    const nearestPlace = (p: Pt) => placePts.reduce<{ pl: TPlace; p: Pt; d: number } | null>((best, q) => {
      const d = Math.hypot(q.p[0] - p[0], q.p[1] - p[1]);
      return !best || d < best.d ? { ...q, d } : best;
    }, null);

    const arrows: Arrow[] = [];
    const sieges: { id: string; at: Pt; side: Force["side"]; ghost: boolean }[] = [];
    for (const f of theatre.forces) {
      const p = to(f.lon, f.lat);
      if (f.stance === "besieging") {
        const near = nearestPlace(f.heading.length ? ll(f.heading[f.heading.length - 1]!) : p);
        sieges.push({ id: f.id, at: near && near.d < 14 ? near.p : p, side: f.side, ghost: ghostly(f) });
        continue;
      }
      if (!MOVING.includes(f.stance) || f.heading.length === 0) continue;
      const pts = curve([p, ...f.heading.map(ll)]);
      const total = lengthOf(pts);
      if (total < 3) continue;
      const raid = f.stance === "raiding";
      const headLen = Math.min(raid ? 3.6 : 5.4, total * 0.45), half = raid ? 1.9 : 2.9;
      const shaft = trim(pts, 0, headLen * 0.85);
      const base = shaft[shaft.length - 1]!, tip = pts[pts.length - 1]!;
      const dx = tip[0] - base[0], dy = tip[1] - base[1], len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const back: Pt = [tip[0] - (dx / len) * headLen, tip[1] - (dy / len) * headLen];
      const head = linePath([tip, [back[0] + nx * half, back[1] + ny * half], [base[0], base[1]], [back[0] - nx * half, back[1] - ny * half]], true);
      arrows.push({ id: f.id, shaft: linePath(shaft), head, ghost: ghostly(f), stance: f.stance, side: f.side, pts });
      for (let i = 0; i < pts.length; i += 2) taken.push({ key: `arrow:${f.id}`, box: around(pts[i]![0], pts[i]![1], 1.3, 1.3) });
    }
    for (const s of sieges) taken.push({ key: `siege:${s.id}`, box: around(s.at[0], s.at[1], 2.2, 2.2) });

    for (const { pl, p } of placePts) taken.push({ key: `place:${pl.id}`, box: around(p[0], p[1], 1.9, 1.9) });
    const focus = to(theatre.focus.lon, theatre.focus.lat);
    // On the whole sheet the frame is the enlarged window; on the enlarged one it is the tactical sheet at its true size.
    const tacticalHalf = 12.5 / proj.milesPerUnit;
    const fa = frame ? to(frame.bounds.west, frame.bounds.north) : null, fb = frame ? to(frame.bounds.east, frame.bounds.south) : null;
    const focusBox: Box = fa && fb ? { x0: fa[0], y0: fa[1], x1: fb[0], y1: fb[1] } : close ? around(focus[0], focus[1], tacticalHalf, tacticalHalf) : around(focus[0], focus[1], 4, 3.2);
    if (!frame && !close) taken.push({ key: "focus", box: focusBox });

    /* focus label */
    const fl = frame ? frame.label : `Tactical sheet: ${theatre.focus.label}`;
    const fw = textWidth(fl, 2.1, true);
    const focusTries: Box[] = [
      { x0: focusBox.x0, y0: focusBox.y0 - 3, x1: focusBox.x0 + fw, y1: focusBox.y0 - 0.3 },
      { x0: focusBox.x0, y0: focusBox.y1 + 0.3, x1: focusBox.x0 + fw, y1: focusBox.y1 + 3 },
      { x0: focusBox.x1 - fw, y0: focusBox.y0 - 3, x1: focusBox.x1, y1: focusBox.y0 - 0.3 },
      { x0: focusBox.x1 - fw, y0: focusBox.y1 + 0.3, x1: focusBox.x1, y1: focusBox.y1 + 3 },
    ];
    const focusLabel = focusTries.find((b) => free(b, "focus", 0.2)) ?? focusTries[0]!;
    taken.push({ key: "focus", box: focusLabel });

    /* forces: the block on its spot if it can be, else drawn aside with a leader */
    const offsets: Pt[] = [[0, 0]];
    for (const r of [6.5, 9, 12, 15, 19, 24, 30]) for (const a of [0, 180, 270, 90, 315, 45, 225, 135, 337, 22, 202, 157, 292, 67, 247, 112]) offsets.push([Math.cos((a * Math.PI) / 180) * r, Math.sin((a * Math.PI) / 180) * r * 0.8]);
    const forces: Placed[] = [];
    for (const f of theatre.forces) {
      const p = to(f.lon, f.lat);
      const ghost = ghostly(f);
      const ic = iconSize(f.echelon, ICON);
      // Half the counter each way, with its pips above, and a little air.
      const hw = ic.w / 2 + 0.4, up = ic.top + 0.3, down = ic.h / 2 + 0.4, gap = hw + 0.9;
      const counter = (c: Pt): Box => ({ x0: c[0] - hw, y0: c[1] - up, x1: c[0] + hw, y1: c[1] + down });
      const second = [f.commander, f.strengthText].filter(Boolean).join(" · ");
      const lines: Placed["lines"] = [{ text: f.name, size: 2.75, cls: "of-name" }];
      if (second.length <= 38 || !f.commander) lines.push({ text: second, size: 2.15, cls: "of-sub" });
      else lines.push({ text: f.commander, size: 2.15, cls: "of-sub" }, { text: f.strengthText, size: 2.15, cls: "of-sub" });
      const tw = Math.max(...lines.map((l) => textWidth(l.text, l.size, l.cls === "of-name"))), th = lines.reduce((s, l) => s + l.size * 1.18, 0);
      let best: Placed | null = null;
      const key = `force:${f.id}`;
      outer: for (const [ox, oy] of offsets) {
        const c: Pt = [p[0] + ox, p[1] + oy];
        const block = counter(c);
        if (!free(block, ox === 0 && oy === 0 ? [`arrow:${f.id}`, `siege:${f.id}`] : key, 0.2)) continue;
        const sides: Array<"start" | "end" | "middle"> = ox < -1 ? ["end", "start", "middle"] : ["start", "end", "middle"];
        for (const anchor of sides) {
          const box: Box = anchor === "start" ? { x0: c[0] + gap - 0.2, y0: c[1] - th / 2, x1: c[0] + gap + 0.3 + tw, y1: c[1] + th / 2 }
            : anchor === "end" ? { x0: c[0] - gap - 0.3 - tw, y0: c[1] - th / 2, x1: c[0] - gap + 0.2, y1: c[1] + th / 2 }
            : { x0: c[0] - tw / 2, y0: c[1] + down + 0.3, x1: c[0] + tw / 2, y1: c[1] + down + 0.3 + th };
          if (!free(box, key, 0.5)) continue;
          best = { f, p, c, ghost, lines, anchor, box, tx: anchor === "start" ? c[0] + gap : anchor === "end" ? c[0] - gap : c[0], ty: box.y0 };
          break outer;
        }
      }
      if (!best) {
        const c = p;
        best = { f, p, c, ghost, lines, anchor: "start", box: { x0: c[0] + gap - 0.2, y0: c[1] - th / 2, x1: c[0] + gap + 0.3 + tw, y1: c[1] + th / 2 }, tx: c[0] + gap, ty: c[1] - th / 2 };
      }
      taken.push({ key, box: counter(best.c) }, { key, box: best.box });
      forces.push(best);
    }

    /* place names */
    const rank: Record<TPlace["kind"], number> = { capital: 0, fortress: 1, city: 1, port: 1, town: 2, pass: 3 };
    const places = [...placePts].sort((a, b) => rank[a.pl.kind] - rank[b.pl.kind]).map(({ pl, p }) => {
      const size = pl.kind === "capital" ? 2.5 : 2.15;
      const w = textWidth(pl.name, size, pl.kind === "capital"), h = size * 1.15;
      const tries: Array<{ box: Box; x: number; anchor: "start" | "end" | "middle"; y: number }> = [
        { box: { x0: p[0] + 2.4, y0: p[1] - h / 2, x1: p[0] + 2.6 + w, y1: p[1] + h / 2 }, x: p[0] + 2.5, anchor: "start", y: p[1] + size * 0.36 },
        { box: { x0: p[0] - 2.6 - w, y0: p[1] - h / 2, x1: p[0] - 2.4, y1: p[1] + h / 2 }, x: p[0] - 2.5, anchor: "end", y: p[1] + size * 0.36 },
        { box: { x0: p[0] - w / 2, y0: p[1] + 2.2, x1: p[0] + w / 2, y1: p[1] + 2.2 + h }, x: p[0], anchor: "middle", y: p[1] + 2.2 + size * 0.86 },
        { box: { x0: p[0] - w / 2, y0: p[1] - 2.3 - h, x1: p[0] + w / 2, y1: p[1] - 2.3 }, x: p[0], anchor: "middle", y: p[1] - 2.6 },
        { box: { x0: p[0] + 1.8, y0: p[1] + 1.2, x1: p[0] + 2 + w, y1: p[1] + 1.2 + h }, x: p[0] + 1.9, anchor: "start", y: p[1] + 1.2 + size * 0.86 },
        { box: { x0: p[0] - 2 - w, y0: p[1] - 1.2 - h, x1: p[0] - 1.8, y1: p[1] - 1.2 }, x: p[0] - 1.9, anchor: "end", y: p[1] - 1.5 },
      ];
      const fit = tries.find((t) => free(t.box, `place:${pl.id}`, 0.25));
      if (fit) taken.push({ key: `place:${pl.id}`, box: fit.box });
      return { pl, p, size, text: fit };
    });

    /* river names, written along the water where there is room */
    const rivers = theatre.rivers.map((r) => {
      const pts = curve(r.points.map(ll), 0, 6);
      const total = lengthOf(pts);
      let name: { x: number; y: number; angle: number } | undefined;
      const w = textWidth(r.name, 2, false) + 1;
      if (total > w * 1.6) {
        for (const fr of [0.5, 0.35, 0.65, 0.22, 0.78]) {
          const i = Math.round(fr * (pts.length - 1));
          const a = pts[Math.max(0, i - 3)]!, b = pts[Math.min(pts.length - 1, i + 3)]!, m = pts[i]!;
          let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
          if (angle > 90) angle -= 180;
          if (angle <= -90) angle += 180;
          const nx = Math.sin((angle * Math.PI) / 180), ny = -Math.cos((angle * Math.PI) / 180);
          const x = m[0] + nx * 1.5, y = m[1] + ny * 1.5;
          const r2 = w / 2;
          const box: Box = Math.abs(angle) < 30 ? { x0: x - r2, y0: y - 1.4, x1: x + r2, y1: y + 1.4 } : { x0: x - r2 * 0.75, y0: y - r2 * 0.75, x1: x + r2 * 0.75, y1: y + r2 * 0.75 };
          if (!free(box, `river:${r.name}`, 0.2)) continue;
          taken.push({ key: `river:${r.name}`, box });
          name = { x, y, angle };
          break;
        }
      }
      return { name: r.name, d: linePath(pts), label: name };
    });

    /* ranges, regions, countries and seas: only where nothing else is written */
    const order: Record<string, number> = { range: 0, sea: 1, country: 2, region: 3 };
    const labels = [...theatre.labels].sort((a, b) => order[a.kind]! - order[b.kind]!).flatMap((l) => {
      const size = l.kind === "country" ? 3.4 : l.kind === "sea" ? 2.6 : l.kind === "range" ? 2.25 : 2.1;
      const spacing = l.kind === "country" ? 1.5 : l.kind === "region" ? 0.5 : l.kind === "range" ? 0.35 : 0.3;
      const [x, y] = to(l.lon, l.lat);
      const w = textWidth(l.text, size) + l.text.length * spacing;
      const box: Box = { x0: x - w / 2, y0: y - size * 0.6, x1: x + w / 2, y1: y + size * 0.6 };
      if (!free(box, "", l.kind === "country" ? -1.2 : 0.2)) return [];
      taken.push({ key: `label:${l.text}`, box });
      return [{ ...l, x, y, size, spacing }];
    });

    return { arrows, sieges, forces, places, focus, focusBox, focusLabel, fl, rivers, labels };
  }, [theatre, proj, close, frame?.label]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (s: Sel) => (e: { stopPropagation(): void }) => { e.stopPropagation(); setSel(s); };
  const keyPick = (s: Sel) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(s); } };
  const bar = close ? 10 : 100, hundred = bar / proj.milesPerUnit;
  const goFrame = (e: { stopPropagation(): void }) => {
    e.stopPropagation();
    if (frame) document.getElementById("op-inset")?.scrollIntoView({ behavior: "smooth", block: "start" });
    else onTactical();
  };

  return (
          <svg className={close ? "op-close" : "op-whole"} viewBox={`0 0 ${W} ${H.toFixed(2)}`} role="img" aria-label={`${theatre.title}. ${theatre.caveat}`} onClick={() => setSel(null)}>
            <defs>
              <clipPath id={`land${uid}`}><path d={landPath} /></clipPath>
              <clipPath id={`sheet${uid}`}><rect x={0} y={0} width={W} height={H} /></clipPath>
              <clipPath id={`ha${uid}`}><rect x={-3} y={-3} width={3} height={6} /></clipPath>
              <clipPath id={`hb${uid}`}><rect x={0} y={-3} width={3} height={6} /></clipPath>
            </defs>
            <g clipPath={`url(#sheet${uid})`}>
              {(image || ground.byCoast) && <rect x={0} y={0} width={W} height={H} style={{ fill: SEA_COLOUR[theme] }} />}
              {ground.byCoast && !image && <path className="op-land" d={landPath} />}
              {image && (
                <g clipPath={ground.byCoast ? `url(#land${uid})` : undefined}>
                  <image href={image} x={0} y={0} width={W} height={H} preserveAspectRatio="none" />
                </g>
              )}
              {control && (
                <g clipPath={ground.byCoast ? `url(#land${uid})` : undefined} className="op-control" aria-hidden="true">
                  <image href={control} x={0} y={0} width={W} height={H} preserveAspectRatio="none" />
                </g>
              )}
              {theatre.coast.map((c, i) => <path key={i} className="op-coast" d={linePath(c.map(ll), isClosed(c))} />)}
              {lay.rivers.map((r) => <path key={r.name} className="op-river" d={r.d}><title>{r.name}</title></path>)}
              {theatre.borders.map((b) => <path key={b.name} className="op-border" d={linePath(curve(b.points.map(ll), 0, 4))}><title>{`Frontier: ${b.name}`}</title></path>)}
              {theatre.roads.map((r, i) => <path key={i} className="op-road" d={linePath(curve(r.points.map(ll), 0, 5))}>{r.name && <title>{r.name}</title>}</path>)}

              <g className="op-labels" aria-hidden="true">
                {lay.labels.map((l) => (
                  <text key={`${l.kind}:${l.text}`} className={`op-label op-${l.kind}`} x={l.x} y={l.y + l.size * 0.35} textAnchor="middle" style={{ fontSize: `${l.size}px`, letterSpacing: `${l.spacing}px` }}>{l.text}</text>
                ))}
                {lay.rivers.map((r) => r.label && (
                  <text key={r.name} className="op-river-name" x={r.label.x} y={r.label.y + 0.7} textAnchor="middle" transform={`rotate(${r.label.angle.toFixed(1)} ${r.label.x.toFixed(2)} ${r.label.y.toFixed(2)})`}>{r.name}</text>
                ))}
              </g>

              {lay.sieges.map((s) => <circle key={s.id} className={`op-siege side-${s.side}${s.ghost ? " ghost" : ""}`} cx={s.at[0]} cy={s.at[1]} r={4.3} />)}
              {lay.arrows.map((a) => (
                <g key={a.id} className={`op-arrow side-${a.side} st-${a.stance}${a.ghost ? " ghost" : ""}${sel?.type === "force" && sel.id === a.id ? " on" : ""}`} onClick={pick({ type: "force", id: a.id })}>
                  <path className="oa-case" d={a.shaft} />
                  <path className="oa-case oa-head-case" d={a.head} />
                  <path className="oa-shaft" d={a.shaft} />
                  <path className="oa-head" d={a.head} />
                </g>
              ))}

              {lay.places.map(({ pl, p, size, text }) => {
                const on = sel?.type === "place" && sel.id === pl.id;
                return (
                  <g key={pl.id} className={`op-place kind-${pl.kind}${on ? " on" : ""}`} tabIndex={0} role="button" aria-label={`${pl.name}. ${KIND_WORDS[pl.kind]}. ${HELD_WORDS[pl.held]}.`}
                     onClick={pick({ type: "place", id: pl.id })} onKeyDown={keyPick({ type: "place", id: pl.id })}>
                    <title>{`${pl.name}: ${KIND_WORDS[pl.kind].toLowerCase()}, ${HELD_WORDS[pl.held].toLowerCase()}`}</title>
                    <circle className="hit" cx={p[0]} cy={p[1]} r={3} />
                    <g transform={`translate(${p[0].toFixed(2)} ${p[1].toFixed(2)})`} style={{ ["--ha" as string]: `url(#ha${uid})`, ["--hb" as string]: `url(#hb${uid})` }}>
                      <PlaceMark kind={pl.kind} held={pl.held} />
                    </g>
                    {(text || on) && <text className="op-place-name" x={text?.x ?? p[0] + 2.5} y={text?.y ?? p[1] + 0.8} textAnchor={text?.anchor ?? "start"} style={{ fontSize: `${size}px` }}>{pl.name}</text>}
                  </g>
                );
              })}

              <g className="op-focus" tabIndex={0} role="button" aria-label={frame ? `${lay.fl}.` : `${lay.fl}. Go back to the tactical sheet.`} onClick={goFrame}
                 onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goFrame(e); } }}>
                <title>{frame ? "This ground is drawn larger below, with each corps." : "The ground of the tactical sheet. Click to go back to it."}</title>
                <rect className="of-frame" x={lay.focusBox.x0} y={lay.focusBox.y0} width={lay.focusBox.x1 - lay.focusBox.x0} height={lay.focusBox.y1 - lay.focusBox.y0} rx={0.6} />
                <rect className="hit" x={lay.focusLabel.x0} y={lay.focusLabel.y0} width={lay.focusLabel.x1 - lay.focusLabel.x0} height={lay.focusLabel.y1 - lay.focusLabel.y0} />
                <text className="of-label" x={lay.focusLabel.x0} y={lay.focusLabel.y1 - 0.75}>{lay.fl}</text>
              </g>

              {lay.forces.map(({ f, p, c }) => (Math.hypot(c[0] - p[0], c[1] - p[1]) > 0.5 ? (
                <g key={`ld-${f.id}`} className={`op-leader side-${f.side}`}><line x1={p[0]} y1={p[1]} x2={c[0]} y2={c[1]} /><circle cx={p[0]} cy={p[1]} r={0.75} /></g>
              ) : null))}
              {lay.forces.map(({ f, c, ghost, lines, tx, ty, anchor }) => {
                const on = sel?.type === "force" && sel.id === f.id;
                let y = ty;
                return (
                  <g key={f.id} className={`op-force side-${f.side} st-${f.stance}${ghost ? " ghost" : ""}${on ? " on" : ""}`} tabIndex={0} role="button"
                     aria-label={`${f.name}, ${f.strengthText}. ${STANCE_WORDS[f.stance]}.${f.asOfText ? " " + f.asOfText + "." : ""}`}
                     onClick={pick({ type: "force", id: f.id })} onKeyDown={keyPick({ type: "force", id: f.id })}>
                    <title>{`${f.name}: ${STANCE_WORDS[f.stance].toLowerCase()}. ${f.note}`}</title>
                    <g transform={`translate(${c[0].toFixed(2)} ${c[1].toFixed(2)})`}>
                      {on && (() => { const s = iconSize(f.echelon, ICON); return <rect className="of-ring" x={-s.w / 2 - 1} y={-s.top - 0.6} width={s.w + 2} height={s.top + s.h / 2 + 1.4} rx={1} />; })()}
                      <UnitIcon echelon={f.echelon} branch={f.branch} state={ghost ? "ghost" : "solid"} scale={ICON} />
                    </g>
                    <text className="of-text" textAnchor={anchor}>
                      {lines.map((l, i) => { y += l.size * 1.18; return <tspan key={i} x={tx} y={y - l.size * 0.28} className={l.cls} style={{ fontSize: `${l.size}px` }}>{l.text}</tspan>; })}
                    </text>
                  </g>
                );
              })}

              <g className="op-furniture" aria-hidden="true">
                <g transform={`translate(${W - 7} 8)`} className="op-north"><line x1={0} y1={5} x2={0} y2={-3} /><path d="M -1.6 -0.6 L 0 -3.6 L 1.6 -0.6" /><text y={9} textAnchor="middle">N</text></g>
                {hundred > 6 && hundred < 80 && (
                  <g transform={`translate(5 ${(H - 5).toFixed(2)})`} className="op-scale">
                    <path d={`M 0 -1.2 V 0 H ${hundred.toFixed(2)} V -1.2 M ${(hundred / 2).toFixed(2)} 0 V -0.8`} />
                    <text x={hundred + 1.2} y={0.3}>{bar} miles</text>
                  </g>
                )}
              </g>
            </g>
            <rect className="op-frame" x={0.15} y={0.15} width={W - 0.3} height={H - 0.3} />
          </svg>
  );
}
