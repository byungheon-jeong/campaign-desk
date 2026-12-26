/** The sketch map: hand-drawn SVG from the player's view. North is up. Not to scale. */
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import type { MapMarker, PlayerView, Place, Route } from "@desk/contracts";
import { MARKER_KIND_WORDS, crossingWords, markerWords } from "../words.ts";
import { buildLayout, crossingPoint, shortName, type Label } from "../mapLayout.ts";

type Pt = [number, number];
type Selected = { type: "marker"; id: string } | { type: "group"; id: string } | { type: "route"; id: string } | { type: "place"; id: string } | null;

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

export function MapSketch({ view }: { view: PlayerView }) {
  const [sel, setSel] = useState<Selected>(null);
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
        <span className="map-caveat">{view.map.caveat || "Sketch, not to scale"}</span>
      </figcaption>
      {canClose && (
        <div className="map-toggle" role="group" aria-label="How much of the sketch to show">
          <button type="button" aria-pressed={mode === "close"} onClick={() => setMode("close")}>Close</button>
          <button type="button" aria-pressed={mode === "whole"} onClick={() => setMode("whole")}>Whole sketch</button>
          <span className="quiet">{mode === "close" ? `The ground around ${who}, drawn larger.` : "Everything on the sketch."}</span>
        </div>
      )}
      <svg viewBox={viewBox} className={`map-${lay.mode}`} role="img" aria-label={`${view.map.title}. ${view.map.caveat}`} onClick={() => setSel(null)}>
        <defs>
          <clipPath id={clipId}><rect x={lay.mode === "close" ? 0 : -3} y={lay.mode === "close" ? 0 : -3} width={lay.mode === "close" ? W : 106} height={lay.mode === "close" ? H : 106} /></clipPath>
        </defs>
        {lay.mode === "close" && <rect x={0.2} y={0.2} width={W - 0.4} height={H - 0.4} className="frame" />}
        <g className="north" transform={`translate(${lay.north[0]} ${lay.north[1]})`}>
          <line x1={0} y1={4} x2={0} y2={-2.5} />
          <path d="M -1.3 -0.6 L 0 -3 L 1.3 -0.6" />
          <text y={7.2} textAnchor="middle">N</text>
        </g>

        <g clipPath={`url(#${clipId})`}>
          {view.map.rivers.map((r) => (
            <g key={r.id} className="river">
              <path d={smoothPath(r.points.map(([x, y]) => project(x, y)))} />
            </g>
          ))}

          {view.routes.map((r) => {
            const a = places.get(r.from);
            const b = places.get(r.to);
            if (!a || !b) return null;
            const [x1, y1] = project(a.x, a.y);
            const [x2, y2] = project(b.x, b.y);
            return <line key={r.id} className={`route route-${r.kind}`} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}

          {lay.drifts.map((d) => (
            <circle key={`d-${d.marker.id}`} className={`drift side-${d.marker.side}${d.ringOnly ? " ring-only" : ""}`} cx={d.x} cy={d.y} r={d.r}>
              <title>{`${d.marker.label} could be anywhere inside this ring by now.`}</title>
            </circle>
          ))}
        </g>

        {lay.riverLabels.map((r) => <g key={r.id} className="river"><LabelText label={r.text} className="river-name" /></g>)}
        {lay.notes.map((n, i) => <LabelText key={i} label={n} className="map-label" />)}

        {view.routes.filter((r) => r.crossing).map((r) => {
          const a = places.get(r.from);
          const b = places.get(r.to);
          if (!a || !b || !r.crossing) return null;
          const [sx, sy] = crossingPoint(a, b, view.map.rivers);
          const pt = project(sx, sy);
          if (!lay.inFrame(pt)) return null;
          const on = sel?.type === "route" && sel.id === r.id;
          return (
            <g key={`x-${r.id}`} className={`crossing${on ? " on" : ""}${r.crossing.guns ? " guns" : ""}`} transform={`translate(${pt[0]} ${pt[1]})`}
               tabIndex={0} role="button" aria-label={`Crossing between ${a.name} and ${b.name}`} onClick={pick({ type: "route", id: r.id })} onKeyDown={keyPick({ type: "route", id: r.id })}>
              <title>{crossingWords(r.crossing)}</title>
              <circle r={3.2} className="hit" />
              <path d="M -1.7 -0.8 L 1.7 -0.8 M -1.7 0.8 L 1.7 0.8" />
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
        {!sel && <span className="quiet">Click a marker, a place or a river crossing to see what {who} knows of it.</span>}
      </div>

      <ul className="map-legend" aria-label="Key">
        <li><svg viewBox="-4 -4 8 8"><circle r={3.1} className="here-halo" /><circle r={2} className="here-ring" /><circle r={0.9} className="lg-dot" /></svg>{who} is here</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg own" /></svg>His, with him</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg own hollow" /></svg>His, by report</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe" /></svg>Enemy in sight</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe hollow" /></svg>Reported</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe faded" /></svg>Old report</li>
        <li><svg viewBox="-3 -2 6 4"><rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className="lg foe ghost" /></svg>Lost</li>
        <li><svg viewBox="-3 -2 6 4"><path d="M -1.7 -0.8 L 1.7 -0.8 M -1.7 0.8 L 1.7 0.8" className="lg cross" /></svg>Crossing</li>
      </ul>
    </figure>
  );
}
