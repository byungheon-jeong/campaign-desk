/** The sketch map: hand-drawn SVG from the player's view. North is up. Not to scale. */
import { useId, useMemo, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { MapMarker, PlayerView, Place, Route } from "@desk/contracts";
import { MARKER_KIND_WORDS, crossingWords, markerWords } from "../words.ts";
import { buildLayout, crossingAt, routeRun, shortName, type Box, type GroundLabel, type Label } from "../mapLayout.ts";
import { RELIEF_WORDS, SHOWN_BY_RELIEF, TERRAIN_WORDS, polyPath, type TerrainKind } from "../terrain.ts";
import { buildRelief, groundAt, heightAt, taperPath, validElevation, type Frame } from "../relief.ts";

type Pt = [number, number];
type Selected =
  | { type: "marker"; id: string } | { type: "group"; id: string } | { type: "route"; id: string } | { type: "place"; id: string }
  /** A named piece of ground; `at` is where on it the click fell (map units), when heights are known. */
  | { type: "terrain"; id: string; at?: Pt }
  /** Open ground, at a point of the sheet (map units). */
  | { type: "open"; at: Pt }
  | null;

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);
function useTheme(): "light" | "dark" {
  return useSyncExternalStore(
    (changed) => {
      const q = darkQuery();
      q?.addEventListener("change", changed);
      return () => q?.removeEventListener("change", changed);
    },
    () => (darkQuery()?.matches ? "dark" : "light"),
    () => "light",
  );
}
const hits = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
const plainName = (t: string) => t.toLowerCase().replace(/^the\s+/, "").trim();

function smoothPath(points: Pt[]): string {
  if (points.length < 2) return "";
  const p = (i: number): Pt => points[Math.max(0, Math.min(points.length - 1, i))]!;
  let d = `M ${p(0)[0]} ${p(0)[1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C ${c1[0].toFixed(2)} ${c1[1].toFixed(2)}, ${c2[0].toFixed(2)} ${c2[1].toFixed(2)}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

const BRIDGE_MARK = (
  <>
    <path className="x-bed" d="M -1.5 0 H 1.5" />
    <path className="x-mark" d="M -2.1 -1.25 L -1.4 -0.7 L 1.4 -0.7 L 2.1 -1.25 M -2.1 1.25 L -1.4 0.7 L 1.4 0.7 L 2.1 1.25" />
  </>
);
const FORD_MARK = (
  <>
    <path className="x-bed" d="M -1.9 0 H 1.9" />
    <path className="x-mark x-ford" d="M -1.9 -0.55 H 1.9 M -1.9 0.55 H 1.9" />
  </>
);

/** A brook as drawn water: thin at its spring, swelling towards the river it joins. */
function streamPath(dense: Pt[], points: Pt[], elev: Parameters<typeof heightAt>[0] | undefined, river: Pt[] | undefined): string {
  const a = points[0]!, b = points[points.length - 1]!;
  let firstIsSpring = true;
  if (elev) firstIsSpring = heightAt(elev, a[0], a[1]) >= heightAt(elev, b[0], b[1]);
  else if (river?.length) {
    const near = (p: Pt) => Math.min(...river.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
    firstIsSpring = near(a) >= near(b);
  }
  return taperPath(firstIsSpring ? dense : [...dense].reverse(), 0.12, 0.44);
}

const PLACE_WORDS: Record<Place["kind"], string> = {
  town: "Town", village: "Village", ford: "Ford", bridge: "Bridge", wood: "Wood", ridge: "Ridge", camp: "Camp", hq: "Headquarters", area: "Area",
};
const ROUTE_WORDS: Record<Route["kind"], string> = { road: "Road", track: "Track", cross_country: "Across country" };

function MarkerShape({ m, many }: { m: MapMarker; many?: boolean }) {
  const hollow = m.kind === "own_detached" || m.kind === "reported" || m.kind === "lost";
  return (
    <g className={`mk side-${m.side} kind-${m.kind}`}>
      {many && <rect x={-1.5} y={-2.3} width={4.6} height={3} rx={0.5} className="mk-back" />}
      <rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className={hollow ? "mk-hollow" : "mk-solid"} />
      {m.kind === "lost" && <text className="mk-q" y={0.95} textAnchor="middle">?</text>}
    </g>
  );
}

function LabelText({ label, className }: { label: Label; className: string }) {
  return (
    <text className={`${className}${label.hidden ? " lbl-hidden" : ""}`} textAnchor={label.anchor}>
      {label.lines.map((l, i) => (
        <tspan key={i} x={label.x} y={label.ys[i]} className={l.cls} style={{ fontSize: `${l.size}px`, fontWeight: l.bold ? 700 : undefined }}>{l.text}</tspan>
      ))}
    </text>
  );
}

function GroundText({ label, className }: { label: GroundLabel; className: string }) {
  return (
    <text className={className} x={label.x} y={label.y + label.size * 0.34} textAnchor="middle"
          transform={label.angle ? `rotate(${label.angle.toFixed(1)} ${label.x.toFixed(2)} ${label.y.toFixed(2)})` : undefined}
          style={{ fontSize: `${label.size}px`, letterSpacing: `${label.spacing}px` }}>{label.text}</text>
  );
}

/** Small drawings for the key to the ground, in the same hand as the map. */
const GROUND_KEY: Record<Exclude<TerrainKind, "plain">, { words: string; draw: ReactNode }> = {
  high_ground: { words: "High ground", draw: <><path className="t-fill k-relief" d="M -7 3 Q -6 -3.5 0 -3.5 Q 6 -3.5 7 3 Z" /><path className="t-marks k-relief" d="M -6.6 2 l 1.2 -1.4 M -5.4 -0.6 l 1.5 -0.9 M -3.4 -2.6 l 1.2 0.9 M -1 -3.4 l 0.4 1.5 M 1.4 -3.4 l -0.3 1.5 M 3.6 -2.5 l -1.1 1 M 5.4 -0.5 l -1.5 -0.7 M 6.6 2 l -1.3 -1.3" /></> },
  hills: { words: "Hills", draw: <path className="t-marks k-relief" d="M -7 2.5 q 1.4 -4 3.4 -4 q 2 0 3.4 4 M -0.4 2.5 q 1.4 -5 3.6 -5 q 2 0 3.6 5 M 3.9 -1.6 l 0.5 2 M 4.9 -0.6 l 0.4 1.6" /> },
  ridge: { words: "Ridge", draw: <><path className="t-crest k-relief" d="M -7 0.4 Q 0 -1.2 7 0.2" /><path className="t-marks k-relief" d="M -5.6 -0.4 l -0.3 -1.5 M -3.2 -0.8 l -0.2 -2 M -0.6 -1 l 0 -2.2 M 2 -0.9 l 0.2 -2 M 4.6 -0.5 l 0.3 -1.5 M -5.4 0.7 l -0.3 1.5 M -3 0.3 l -0.2 2 M -0.4 0.1 l 0 2.2 M 2.2 0.2 l 0.2 2 M 4.8 0.6 l 0.3 1.5" /></> },
  valley: { words: "Valley floor", draw: <><path className="t-casing" d="M -7 0 H 7" style={{ strokeWidth: 5.2 }} /><path className="t-floor" d="M -7 0 H 7" style={{ strokeWidth: 4.6 }} /></> },
  wood: { words: "Wood", draw: <><path className="t-fill k-wood" d="M -7 3 Q -7 -3.5 0 -3.5 Q 7 -3.5 7 3 Z" /><path className="t-marks k-wood" d="M -5.2 1.4 a 1.1 1.1 0 0 1 1.3 -1.3 a 1.2 1.2 0 0 1 1.9 -0.3 a 1.1 1.1 0 0 1 1.1 1.6 M -3 1.4 l 0 1.4 M 0.6 -0.4 a 1.1 1.1 0 0 1 1.3 -1.3 a 1.2 1.2 0 0 1 1.9 -0.3 a 1.1 1.1 0 0 1 1.1 1.6 M 2.8 -0.4 l 0 1.4" /></> },
  marsh: { words: "Marsh", draw: <path className="t-marks k-marsh" d="M -6.5 0.4 h 5.4 M -5.2 0 l -0.7 -2.4 M -3.8 0 l 0 -3.2 M -2.4 0 l 0.7 -2.4 M 0.8 3.4 h 5.4 M 2.1 3 l -0.7 -2.4 M 3.5 3 l 0 -3.2 M 4.9 3 l 0.7 -2.4" /> },
  stream: { words: "Stream", draw: <path className="t-stream" d="M -7 1.5 Q -3 -2.5 0 0 Q 3 2.5 7 -1.5" /> },
};
const GROUND_KEY_ORDER: Array<Exclude<TerrainKind, "plain">> = ["high_ground", "hills", "ridge", "valley", "wood", "marsh", "stream"];

export function MapSketch({ view }: { view: PlayerView }) {
  const [sel, setSel] = useState<Selected>(null);
  const [hoverGround, setHoverGround] = useState<string | null>(null);
  const [mode, setMode] = useState<"close" | "whole">("close");
  const clipId = useId();
  const places = useMemo(() => new Map(view.places.map((p) => [p.id, p])), [view.places]);
  const lay = useMemo(() => buildLayout(view, mode), [view, mode]);
  const canClose = places.has(view.character.placeId);
  const who = shortName(view.character.name);
  const { W, H, project } = lay;

  const selMarker = sel?.type === "marker" ? view.markers.find((m) => m.id === sel.id) : undefined;
  const selGroup = sel?.type === "group" ? lay.items.find((it) => it.id === sel.id) : undefined;
  const selRoute = sel?.type === "route" ? view.routes.find((r) => r.id === sel.id) : undefined;
  const selPlace = sel?.type === "place" ? places.get(sel.id) : undefined;
  // The ground speaks when clicked, or when the pointer rests on it and nothing else is chosen.
  const groundId = sel?.type === "terrain" ? sel.id : sel ? null : hoverGround;
  const selGround = groundId ? lay.terrain.find((s) => s.f.id === groundId)?.f : undefined;
  const theme = useTheme();
  const elev = validElevation(view.map.elevation) ? view.map.elevation : undefined;
  const groundKinds = GROUND_KEY_ORDER.filter((k) => lay.terrain.some((s) => s.f.kind === k) && !(elev && SHOWN_BY_RELIEF.includes(k)));
  const frame: Frame = useMemo(
    () => ({ ...(lay.mode === "close" ? { vx: 0, vy: 0, vw: lay.W, vh: lay.H } : { vx: 0, vy: 0, vw: 100, vh: 100 }), scale: lay.scale, ox: lay.ox, oy: lay.oy }),
    [lay],
  );
  // Spot heights first (they are data), then contours and their few figures, keeping off everything written.
  const spots = useMemo(() => {
    if (!elev) return [];
    const taken: Box[] = [...lay.busy];
    const said = new Set([
      ...lay.places.filter((p) => !p.text.hidden).map((p) => plainName(p.place.name)),
      ...lay.terrainLabels.filter((t) => !t.label.hidden).map((t) => plainName(t.label.text)),
    ]);
    return (elev.spots ?? []).flatMap((sp) => {
      const [x, y] = lay.project(sp.x, sp.y);
      if (!lay.inFrame([x, y])) return [];
      let ring = 0;
      for (let k = 0; k < 8; k++) ring += heightAt(elev, sp.x + Math.cos((k * Math.PI) / 4) * 3, sp.y + Math.sin((k * Math.PI) / 4) * 3);
      const top = sp.metres > ring / 8 + 4;
      const metres = Math.round(sp.metres).toString();
      const name = sp.name && !said.has(plainName(sp.name)) ? sp.name : "";
      if (taken.some((t) => hits({ x0: x - 0.8, y0: y - 0.8, x1: x + 0.8, y1: y + 0.8 }, t))) return [];
      let label: { x: number; y: number; anchor: "start" | "end"; name: string } | undefined;
      for (const withName of name ? [name, ""] : [""]) {
        const w = metres.length * 1.05 + (withName ? withName.length * 0.92 + 0.8 : 0);
        for (const side of [1, -1]) {
          const box: Box = side > 0 ? { x0: x + 1, y0: y - 1.1, x1: x + 1.2 + w, y1: y + 1.1 } : { x0: x - 1.2 - w, y0: y - 1.1, x1: x - 1, y1: y + 1.1 };
          if (box.x0 < frame.vx + 1 || box.x1 > frame.vx + frame.vw - 1 || taken.some((t) => hits(box, t, 0.3))) continue;
          taken.push(box);
          label = { x: side > 0 ? x + 1.1 : x - 1.1, y: y + 0.65, anchor: side > 0 ? "start" : "end", name: withName };
          break;
        }
        if (label) break;
      }
      taken.push({ x0: x - 1, y0: y - 1, x1: x + 1, y1: y + 1 });
      return [{ key: `${sp.x}:${sp.y}`, x, y, top, metres, label, words: `${sp.name ? sp.name + ", " : ""}${metres} m` }];
    });
  }, [elev, lay, frame]);
  const relief = useMemo(() => {
    if (!elev) return null;
    const busy = [...lay.busy, ...spots.map((s) => ({ x0: s.x - (s.label?.anchor === "end" ? 9 : 1), y0: s.y - 1.2, x1: s.x + (s.label?.anchor === "start" ? 9 : 1), y1: s.y + 1.2 }))];
    return buildRelief(elev, frame, lay.mode === "whole", theme, busy);
  }, [elev, lay, frame, spots, theme]);
  /** Where on the sheet a click fell, in map units. */
  const sheetPoint = (e: MouseEvent<SVGElement>): Pt | undefined => {
    const svg = e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement);
    const m = svg.getScreenCTM?.();
    if (!m) return undefined;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const at: Pt = [(p.x - lay.ox) / lay.scale, (p.y - lay.oy) / lay.scale];
    return at[0] >= 0 && at[0] <= 100 && at[1] >= 0 && at[1] <= 100 ? at : undefined;
  };
  const openGround = (e: MouseEvent<SVGSVGElement>) => {
    const at = elev ? sheetPoint(e) : undefined;
    setSel(at ? { type: "open", at } : null);
  };
  const selAt = sel?.type === "open" || sel?.type === "terrain" ? sel.at : undefined;
  const selHeight = elev && selAt ? groundAt(elev, selAt[0], selAt[1]) : undefined;
  const mainRiver = view.map.rivers[0]?.points as Pt[] | undefined;
  const pick = (s: Selected) => (e: { stopPropagation(): void }) => {
    e.stopPropagation();
    setSel(s);
  };
  const keyPick = (s: Selected) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSel(s);
    }
  };
  const itemSel = (it: { id: string; markers: MapMarker[] }): Selected =>
    it.markers.length > 1 ? { type: "group", id: it.id } : { type: "marker", id: it.markers[0]!.id };
  const itemOn = (it: { id: string; markers: MapMarker[] }) =>
    (sel?.type === "group" && sel.id === it.id) || (sel?.type === "marker" && sel.id === it.markers[0]!.id && it.markers.length === 1);
  const viewBox = lay.mode === "close" ? `0 0 ${W} ${H}` : "-3 -3 106 106";

  return (
    <figure className="map">
      <figcaption className="map-title">
        <span>{view.map.title}</span>
        <span className="map-caveat">{view.map.caveat || "Sketch, not to scale"}{elev?.caveat ? `. ${elev.caveat.replace(/[.\s]+$/, "")}` : ""}</span>
      </figcaption>
      {canClose && (
        <div className="map-toggle" role="group" aria-label="How much of the sketch to show">
          <button type="button" aria-pressed={mode === "close"} onClick={() => setMode("close")}>Close</button>
          <button type="button" aria-pressed={mode === "whole"} onClick={() => setMode("whole")}>Whole sketch</button>
          <span className="quiet">{mode === "close" ? `The ground around ${who}, drawn larger.` : "Everything on the sketch."}</span>
        </div>
      )}
      <svg viewBox={viewBox} className={`map-${lay.mode}${relief ? " has-relief" : ""}`} role="img" aria-label={`${view.map.title}. ${view.map.caveat}`} onClick={openGround}>
        <defs>
          {/* A surveyed sheet ends at its neat line; a bare sketch may run a little past it. */}
          <clipPath id={clipId}><rect x={lay.mode === "close" || elev ? 0 : -3} y={lay.mode === "close" || elev ? 0 : -3} width={lay.mode === "close" ? W : elev ? 100 : 106} height={lay.mode === "close" ? H : elev ? 100 : 106} /></clipPath>
        </defs>
        {relief && (
          <g className="relief" clipPath={`url(#${clipId})`}>
            {relief.image && <image href={relief.image} x={frame.vx} y={frame.vy} width={frame.vw} height={frame.vh} preserveAspectRatio="none" />}
            <path className="contour" d={relief.contours} />
            <path className="contour contour-index" d={relief.index} />
          </g>
        )}
        {lay.mode === "close" && <rect x={0.2} y={0.2} width={W - 0.4} height={H - 0.4} className="frame" />}
        {lay.mode === "whole" && relief && <rect x={0} y={0} width={100} height={100} className="frame" />}
        <g className="north" transform={`translate(${lay.north[0]} ${lay.north[1]})`}>
          <line x1={0} y1={4} x2={0} y2={-2.5} />
          <path d="M -1.3 -0.6 L 0 -3 L 1.3 -0.6" />
          <text y={7.2} textAnchor="middle">N</text>
        </g>

        <g clipPath={`url(#${clipId})`}>
          <g className="ground">
            {lay.terrain.map((s) => {
              const f = s.f;
              const on = groundId === f.id;
              const words = `${f.name ?? TERRAIN_WORDS[f.kind]}${f.note ? ". " + f.note : ""}`;
              return (
                <g key={f.id} className={`terrain t-${f.kind} relief-${f.relief ?? 1}${on ? " on" : ""}`}
                   onClick={(e) => { e.stopPropagation(); setSel({ type: "terrain", id: f.id, at: elev ? sheetPoint(e) : undefined }); }}
                   onMouseEnter={() => setHoverGround(f.id)} onMouseLeave={() => setHoverGround((h) => (h === f.id ? null : h))}>
                  <title>{words}</title>
                  {elev && SHOWN_BY_RELIEF.includes(f.kind) ? (
                    // The relief shows the shape; the feature keeps its name and a place to click.
                    s.area ? <path className="t-open" d={s.path} /> : <path className="t-hitline" d={s.path} style={{ strokeWidth: f.kind === "valley" ? 6 : 4 }} />
                  ) : (
                    <>
                      {f.kind === "valley" && <path className="t-casing" d={s.path} style={{ strokeWidth: s.band + 0.5 }} />}
                      {f.kind === "valley" && <path className="t-floor" d={s.path} style={{ strokeWidth: s.band }} />}
                      {f.kind === "ridge" && <path className="t-band" d={s.path} style={{ strokeWidth: s.band }} />}
                      {s.area && <path className={f.kind === "plain" ? "t-open" : "t-fill"} d={s.path} />}
                      {s.marks2 && <path className="t-marks t-marks2" d={s.marks2} />}
                      {s.marks && <path className="t-marks" d={s.marks} />}
                      {f.kind === "ridge" && <path className="t-crest" d={s.path} />}
                      {f.kind === "stream" && <path className="t-hitline" d={s.path} />}
                      {f.kind === "stream" && <path className="t-stream-fill" d={streamPath(s.dense, f.points as Pt[], elev, mainRiver)} />}
                    </>
                  )}
                </g>
              );
            })}
          </g>

          {view.map.rivers.map((r) => (
            <g key={r.id} className="river">
              <path className="river-bank" d={smoothPath(r.points.map(([x, y]) => project(x, y)))} />
              <path className="river-water" d={smoothPath(r.points.map(([x, y]) => project(x, y)))} />
            </g>
          ))}

          {view.routes.map((r) => {
            const a = places.get(r.from);
            const b = places.get(r.to);
            if (!a || !b) return null;
            const d = polyPath(routeRun(a, b, r.path as Pt[] | undefined).map(([x, y]) => project(x, y)), false);
            return (
              // A bare sketch with no surveyed line keeps its plain ruled routes.
              <g key={r.id} className={`route route-${r.kind}${!elev && !r.path?.length ? " route-plain" : ""}`}>
                <path className="route-line" d={d} />
                {r.kind === "road" && (elev || r.path?.length) && <path className="route-bed" d={d} />}
              </g>
            );
          })}

          {lay.drifts.map((d) => (
            <circle key={`d-${d.marker.id}`} className={`drift side-${d.marker.side}${d.ringOnly ? " ring-only" : ""}`} cx={d.x} cy={d.y} r={d.r}>
              <title>{`${d.marker.label} could be anywhere inside this ring by now.`}</title>
            </circle>
          ))}
        </g>

        {relief && (
          <g className="relief-figures" aria-hidden="true">
            {relief.labels.map((l, i) => (
              <text key={i} className="contour-label" x={l.x} y={l.y + 0.55} textAnchor="middle" transform={`rotate(${l.angle.toFixed(1)} ${l.x.toFixed(2)} ${l.y.toFixed(2)})`}>{l.text}</text>
            ))}
            {spots.map((sp) => (
              <g key={sp.key} className="spot">
                <title>{sp.words}</title>
                {sp.top ? <path d={`M ${sp.x - 0.75} ${sp.y + 0.5} L ${sp.x} ${sp.y - 0.8} L ${sp.x + 0.75} ${sp.y + 0.5} Z`} /> : <circle cx={sp.x} cy={sp.y} r={0.38} />}
                {sp.label && (
                  <text x={sp.label.x} y={sp.label.y} textAnchor={sp.label.anchor}>
                    {sp.label.anchor === "end" && sp.label.name && <tspan className="spot-name">{sp.label.name} </tspan>}
                    {sp.metres}
                    {sp.label.anchor === "start" && sp.label.name && <tspan className="spot-name"> {sp.label.name}</tspan>}
                  </text>
                )}
              </g>
            ))}
          </g>
        )}
        {selAt && lay.inFrame(project(selAt[0], selAt[1])) && (
          <path className="ground-pin" transform={`translate(${project(selAt[0], selAt[1]).join(" ")})`} d="M -1.3 0 H -0.4 M 0.4 0 H 1.3 M 0 -1.3 V -0.4 M 0 0.4 V 1.3" />
        )}

        <g className="ground-names" aria-hidden="true">
          {lay.bankLabels.map((b) => <GroundText key={b.text} label={b} className="bank-name" />)}
          {lay.terrainLabels.map(({ id, label }) => {
            const kind = lay.terrain.find((s) => s.f.id === id)?.f.kind ?? "plain";
            if (label.hidden && groundId !== id) return null;
            return <GroundText key={id} label={label} className={`t-name t-name-${kind}${groundId === id ? " on" : ""}`} />;
          })}
        </g>

        {lay.riverLabels.map((r) => <g key={r.id} className="river"><LabelText label={r.text} className="river-name" /></g>)}
        {lay.notes.map((n, i) => <LabelText key={i} label={n} className="map-label" />)}

        {view.routes.filter((r) => r.crossing).map((r) => {
          const a = places.get(r.from);
          const b = places.get(r.to);
          if (!a || !b || !r.crossing) return null;
          const at = crossingAt(a, b, view.map.rivers, r.path as Pt[] | undefined);
          const pt = project(at.p[0], at.p[1]);
          if (!lay.inFrame(pt)) return null;
          const on = sel?.type === "route" && sel.id === r.id;
          const bridge = a.kind === "bridge" || b.kind === "bridge" || (a.kind !== "ford" && b.kind !== "ford" && /\bbridge\b/i.test(r.crossing.note ?? ""));
          return (
            <g key={`x-${r.id}`} className={`crossing${on ? " on" : ""}${r.crossing.guns ? " guns" : ""}${bridge ? " is-bridge" : " is-ford"}`} transform={`translate(${pt[0]} ${pt[1]})`}
               tabIndex={0} role="button" aria-label={`Crossing between ${a.name} and ${b.name}`} onClick={pick({ type: "route", id: r.id })} onKeyDown={keyPick({ type: "route", id: r.id })}>
              <title>{crossingWords(r.crossing)}</title>
              <circle r={3.2} className="hit" />
              <g transform={`rotate(${at.angle.toFixed(1)})`}>{bridge ? BRIDGE_MARK : FORD_MARK}</g>
            </g>
          );
        })}

        {lay.here && (
          <g className="here" transform={`translate(${lay.here[0]} ${lay.here[1]})`}>
            <circle r={3.4} className="here-halo" />
            <circle r={2.3} className="here-ring" />
          </g>
        )}

        {lay.items.filter((it) => it.inFrame).map((it) => (
          <line key={`l-${it.id}`} className="leader" x1={it.ax} y1={it.ay} x2={it.cx} y2={it.cy} />
        ))}

        {lay.places.map(({ place: p, x, y, isHere, text }) => {
          const on = sel?.type === "place" && sel.id === p.id;
          return (
            <g key={p.id} className={`place place-${p.kind}${on ? " on" : ""}${isHere ? " is-here" : ""}`} onClick={pick({ type: "place", id: p.id })}>
              <title>{`${p.name}${p.note ? ". " + p.note : ""}`}</title>
              <circle cx={x} cy={y} r={2.6} className="hit" />
              {p.kind === "area" ? <circle cx={x} cy={y} r={0.7} className="dot-area" /> : <circle cx={x} cy={y} r={p.kind === "town" ? 1.5 : 1.1} className="dot" />}
              <LabelText label={text} className="place-name" />
            </g>
          );
        })}

        {lay.off.map((o) => {
          const m = o.item.markers[0]!;
          return (
            <g key={`off-${o.item.id}`} className={`off side-${m.side}${itemOn(o.item) ? " on" : ""}`} tabIndex={0} role="button" aria-label={o.line}
               onClick={pick(itemSel(o.item))} onKeyDown={keyPick(itemSel(o.item))}>
              <title>{o.line}</title>
              <circle cx={o.ax} cy={o.ay} r={2.6} className="hit" />
              <path d="M 1.9 0 L -1.3 -1.5 L -0.5 0 L -1.3 1.5 Z" transform={`translate(${o.ax} ${o.ay}) rotate(${o.angle})`} />
              {o.text && <rect className="hit" x={o.text.box.x0} y={o.text.box.y0} width={o.text.box.x1 - o.text.box.x0} height={o.text.box.y1 - o.text.box.y0} />}
              {o.text && <LabelText label={o.text} className="off-name" />}
            </g>
          );
        })}

        {lay.items.filter((it) => it.inFrame).map((it) => {
          const m = it.markers[0]!;
          const on = itemOn(it);
          const many = it.markers.length > 1;
          const words = many ? `${it.label}: ${it.strength}` : `${m.label}: ${markerWords(m)}`;
          return (
            <g key={it.id} className={`marker${on ? " on" : ""}`} tabIndex={0} role="button"
               aria-label={words} onClick={pick(itemSel(it))} onKeyDown={keyPick(itemSel(it))}>
              <title>{words}</title>
              <g transform={`translate(${it.cx} ${it.cy})`}>
                {on && <rect x={-3.1} y={-2.9} width={6.6} height={5.2} rx={0.9} className="mk-ring" />}
                <MarkerShape m={m} many={many} />
              </g>
              {it.text && !it.text.hidden && <rect className="hit" x={it.text.box.x0} y={it.text.box.y0} width={it.text.box.x1 - it.text.box.x0} height={it.text.box.y1 - it.text.box.y0} />}
              {it.text && <LabelText label={it.text} className={`mk-label side-${m.side} kind-${m.kind}`} />}
            </g>
          );
        })}
      </svg>

      {lay.off.length > 0 && (
        <ul className="map-off" aria-label="Off the sketch">
          {lay.off.map((o) => {
            const m = o.item.markers[0]!;
            const ring = lay.drifts.find((d) => d.marker.id === m.id);
            return (
              <li key={o.item.id} className={`side-${m.side}`}>
                <button type="button" onClick={pick(itemSel(o.item))} aria-pressed={itemOn(o.item)}>
                  <svg viewBox="-3 -2 6 4" aria-hidden="true"><path d="M 1.9 0 L -1.3 -1.5 L -0.5 0 L -1.3 1.5 Z" transform={`rotate(${o.angle})`} /></svg>
                  <span>{o.line}{ring ? "; it could be as near as the faint dashed ring" : ""}.</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="map-info" aria-live="polite">
        {selMarker && (
          <>
            <strong>{selMarker.label}</strong> <span className="tag">{MARKER_KIND_WORDS[selMarker.kind]}</span>
            <div>{selMarker.strengthText ? `Strength: ${selMarker.strengthText}.` : "Strength unknown."}</div>
            <div className="cap">{markerWords(selMarker)}.</div>
            {selMarker.kind === "stale" && selMarker.driftRadius > 0 && <div className="quiet">The dashed ring shows how far it could have moved since.</div>}
          </>
        )}
        {selGroup && (
          <>
            <strong>{selGroup.label}</strong> <span className="tag">{MARKER_KIND_WORDS[selGroup.markers[0]!.kind]}</span>
            <div>{selGroup.strength} in all, at {places.get(selGroup.markers[0]!.placeId ?? "")?.name ?? "one place"}.</div>
            <ul className="map-group">
              {selGroup.markers.map((m) => (
                <li key={m.id}><strong>{m.label}</strong>{m.strengthText ? `: ${m.strengthText}` : ""}</li>
              ))}
            </ul>
          </>
        )}
        {selRoute && (
          <>
            <strong>{places.get(selRoute.from)?.name} to {places.get(selRoute.to)?.name}</strong>{" "}
            <span className="tag">{ROUTE_WORDS[selRoute.kind]}, about {selRoute.miles} miles</span>
            {selRoute.crossing && <div>{crossingWords(selRoute.crossing)}</div>}
          </>
        )}
        {selPlace && (
          <>
            <strong>{selPlace.name}</strong> <span className="tag">{PLACE_WORDS[selPlace.kind]}{selPlace.bank !== "none" ? `, ${selPlace.bank} bank` : ""}</span>
            {selPlace.id === view.character.placeId && <div>{who} is here.</div>}
            {selPlace.note && <div>{selPlace.note}</div>}
            {selPlace.invented && <div className="quiet">Made up for the campaign.</div>}
          </>
        )}
        {selGround && (
          <>
            <strong>{selGround.name ?? TERRAIN_WORDS[selGround.kind]}</strong>{" "}
            <span className="tag">
              {TERRAIN_WORDS[selGround.kind]}
              {(selGround.kind === "high_ground" || selGround.kind === "hills" || selGround.kind === "ridge") ? `, ${RELIEF_WORDS[selGround.relief ?? 1]}` : ""}
            </span>
            {selGround.note ? <div className="cap">{selGround.note}{/[.!?]$/.test(selGround.note) ? "" : "."}</div> : <div className="quiet">Nothing particular is known of this ground.</div>}
            {selHeight && <div className="cap">Where you clicked: {selHeight.words}.</div>}
            {selGround.invented && <div className="quiet">Made up for the campaign.</div>}
          </>
        )}
        {sel?.type === "open" && selHeight && (
          <>
            <strong>Open ground</strong> <span className="tag">about {selHeight.metres.toLocaleString("en-GB")} m</span>
            <div className="cap">{selHeight.words}.</div>
            <div className="quiet">Read from the contours, so only as good as the survey.</div>
          </>
        )}
        {!sel && !selGround && <span className="quiet">Click a marker, a place, a crossing or the ground itself to see what {who} knows of it.</span>}
      </div>

      <ul className="map-legend" aria-label="Key">
        <li><svg viewBox="-4 -4 8 8"><circle r={3.1} className="here-halo" /><circle r={2} className="here-ring" /><circle r={0.9} className="lg-dot" /></svg>{who} is here</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg own" /></svg>His, with him</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg own hollow" /></svg>His, by report</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe" /></svg>Enemy in sight</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe hollow" /></svg>Reported</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe faded" /></svg>Old report</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe ghost" /></svg>Lost</li>
        {view.routes.some((r) => r.kind === "road" && (elev || r.path?.length)) && <li><svg viewBox="-4 -2 8 4" className="route route-road"><path className="route-line" d="M -4 0 H 4" /><path className="route-bed" d="M -4 0 H 4" /></svg>Road</li>}
        {view.routes.some((r) => r.kind === "track" && (elev || r.path?.length)) && <li><svg viewBox="-4 -2 8 4" className="route route-track"><path className="route-line" d="M -4 0 H 4" /></svg>Track</li>}
        {view.routes.some((r) => r.kind === "cross_country" && (elev || r.path?.length)) && <li><svg viewBox="-4 -2 8 4" className="route route-cross_country"><path className="route-line" d="M -4 0 H 4" /></svg>Across country</li>}
        <li><svg viewBox="-3 -2 6 4" className="crossing is-bridge">{BRIDGE_MARK}</svg>Bridge</li>
        <li><svg viewBox="-3 -2 6 4" className="crossing is-ford">{FORD_MARK}</svg>Ford</li>
      </ul>
      {relief && (
        <ul className="map-legend relief-legend" aria-label="Key to the relief">
          <li className="legend-head">Relief</li>
          <li>
            <svg viewBox="-8 -4.5 16 9" aria-hidden="true">
              <path className="contour" d="M -7 2.6 Q -2 -0.4 7 1.4 M -7 -1.6 Q -1 -4.6 7 -2.8" />
              <path className="contour contour-index" d="M -7 0.6 Q -2 -2.6 7 -0.7" />
            </svg>
            Contours every {relief.interval} m, heavier every {relief.interval * relief.indexEvery} m
          </li>
          <li>
            <svg viewBox="-8 -4.5 16 9" aria-hidden="true">
              <path className="k-shade" d="M 0 -3.4 L 6.5 3.4 L -1 3.4 Z" /><path className="k-lit" d="M 0 -3.4 L -1 3.4 L -6.5 3.4 Z" />
              <path className="k-ray" d="M -7.4 -4 L -4.2 -0.8 M -4.2 -0.8 l -0.2 -1.5 M -4.2 -0.8 l -1.5 -0.2" />
            </svg>
            Light from the north-west
          </li>
          {spots.length > 0 && <li><svg viewBox="-4 -3 8 6" className="spot" aria-hidden="true"><path d="M -1.6 1.3 L 0 -1.6 L 1.6 1.3 Z" /></svg>Height in metres</li>}
          <li className="quiet">Lower ground is tinted green-grey, higher ground warm.</li>
        </ul>
      )}
      {groundKinds.length > 0 && (
        <ul className="map-legend ground-legend" aria-label="Key to the ground">
          <li className="legend-head">The ground</li>
          {groundKinds.map((k) => (
            <li key={k}><svg viewBox="-8 -4.5 16 9" aria-hidden="true">{GROUND_KEY[k].draw}</svg>{GROUND_KEY[k].words}</li>
          ))}
        </ul>
      )}
    </figure>
  );
}
