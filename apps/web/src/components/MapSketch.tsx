/** The sketch map: hand-drawn SVG from the player's view. North is up. Not to scale. */
import { useMemo, useState, type KeyboardEvent } from "react";
import type { MapMarker, PlayerView, Place, Route } from "@desk/contracts";
import { MARKER_KIND_WORDS, ageShort, crossingWords, markerWords } from "../words.ts";

type Pt = [number, number];
type Selected = { type: "marker"; id: string } | { type: "route"; id: string } | { type: "place"; id: string } | null;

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
function crossingPoint(from: Place, to: Place, rivers: PlayerView["map"]["rivers"]): Pt {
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

const PLACE_WORDS: Record<Place["kind"], string> = {
  town: "Town", village: "Village", ford: "Ford", bridge: "Bridge", wood: "Wood", ridge: "Ridge", camp: "Camp", hq: "Headquarters", area: "Area",
};
const ROUTE_WORDS: Record<Route["kind"], string> = { road: "Road", track: "Track", cross_country: "Across country" };

function MarkerShape({ m }: { m: MapMarker }) {
  const hollow = m.kind === "own_detached" || m.kind === "reported" || m.kind === "lost";
  return (
    <g className={`mk side-${m.side} kind-${m.kind}`}>
      <rect x={-2.3} y={-1.5} width={4.6} height={3} rx={0.5} className={hollow ? "mk-hollow" : "mk-solid"} />
      {m.kind === "lost" && <text className="mk-q" y={0.95} textAnchor="middle">?</text>}
    </g>
  );
}

export function MapSketch({ view }: { view: PlayerView }) {
  const [sel, setSel] = useState<Selected>(null);
  const places = useMemo(() => new Map(view.places.map((p) => [p.id, p])), [view.places]);

  // Markers that share a spot are stacked upwards so each can be read and clicked.
  const placed = useMemo(() => {
    const stacks = new Map<string, number>();
    return view.markers.map((m) => {
      const key = `${Math.round(m.x)}:${Math.round(m.y)}`;
      const n = stacks.get(key) ?? 0;
      stacks.set(key, n + 1);
      return { m, cx: m.x, cy: m.y - 3.6 - n * 3.9 };
    });
  }, [view.markers]);

  const selMarker = sel?.type === "marker" ? view.markers.find((m) => m.id === sel.id) : undefined;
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

  return (
    <figure className="map">
      <figcaption className="map-title">
        <span>{view.map.title}</span>
        <span className="map-caveat">{view.map.caveat || "Sketch, not to scale"}</span>
      </figcaption>
      <svg viewBox="-3 -3 106 106" role="img" aria-label={`${view.map.title}. ${view.map.caveat}`} onClick={() => setSel(null)}>
        <g className="north" transform="translate(96 5)">
          <line x1={0} y1={4} x2={0} y2={-2.5} />
          <path d="M -1.3 -0.6 L 0 -3 L 1.3 -0.6" />
          <text y={7.2} textAnchor="middle">N</text>
        </g>

        {view.map.rivers.map((r) => {
          const mid = r.points[1];
          return (
            <g key={r.id} className="river">
              <path d={smoothPath(r.points)} />
              {mid && <text x={mid[0] - 2.2} y={mid[1] - 4} textAnchor="end">{r.name}</text>}
            </g>
          );
        })}

        {view.routes.map((r) => {
          const a = places.get(r.from);
          const b = places.get(r.to);
          if (!a || !b) return null;
          return <line key={r.id} className={`route route-${r.kind}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
        })}

        {view.map.labels.map((l, i) => (
          <text key={i} className="map-label" x={l.x} y={l.y} textAnchor="middle">{l.text}</text>
        ))}

        {placed.filter(({ m }) => m.kind === "stale" && m.driftRadius > 0).map(({ m }) => (
          <circle key={`d-${m.id}`} className={`drift side-${m.side}`} cx={m.x} cy={m.y} r={m.driftRadius}>
            <title>{`${m.label} could be anywhere in this circle by now.`}</title>
          </circle>
        ))}

        {view.routes.filter((r) => r.crossing).map((r) => {
          const a = places.get(r.from);
          const b = places.get(r.to);
          if (!a || !b || !r.crossing) return null;
          const [x, y] = crossingPoint(a, b, view.map.rivers);
          const on = sel?.type === "route" && sel.id === r.id;
          return (
            <g key={`x-${r.id}`} className={`crossing${on ? " on" : ""}${r.crossing.guns ? " guns" : ""}`} transform={`translate(${x} ${y})`}
               tabIndex={0} role="button" aria-label={`Crossing between ${a.name} and ${b.name}`} onClick={pick({ type: "route", id: r.id })} onKeyDown={keyPick({ type: "route", id: r.id })}>
              <title>{crossingWords(r.crossing)}</title>
              <circle r={3.2} className="hit" />
              <path d="M -1.7 -0.8 L 1.7 -0.8 M -1.7 0.8 L 1.7 0.8" />
            </g>
          );
        })}

        {view.places.map((p) => {
          const on = sel?.type === "place" && sel.id === p.id;
          const left = p.x > 80;
          return (
            <g key={p.id} className={`place place-${p.kind}${on ? " on" : ""}`} onClick={pick({ type: "place", id: p.id })}>
              <title>{`${p.name}${p.note ? ". " + p.note : ""}`}</title>
              {p.kind === "area" ? <circle cx={p.x} cy={p.y} r={0.7} className="dot-area" /> : <circle cx={p.x} cy={p.y} r={p.kind === "town" ? 1.5 : 1.1} className="dot" />}
              <text x={p.x + (left ? -2 : 2)} y={p.y + 3.4} textAnchor={left ? "end" : "start"}>{p.name}</text>
            </g>
          );
        })}

        {placed.map(({ m, cx, cy }) => {
          const on = sel?.type === "marker" && sel.id === m.id;
          const left = m.x > 72;
          const aged = m.kind === "own_detached" || m.kind === "reported" || m.kind === "stale" || m.kind === "lost";
          return (
            <g key={m.id} className={`marker${on ? " on" : ""}`} transform={`translate(${cx} ${cy})`} tabIndex={0} role="button"
               aria-label={`${m.label}: ${markerWords(m)}`} onClick={pick({ type: "marker", id: m.id })} onKeyDown={keyPick({ type: "marker", id: m.id })}>
              <title>{`${m.label}: ${markerWords(m)}`}</title>
              {on && <rect x={-3.1} y={-2.3} width={6.2} height={4.6} rx={0.9} className="mk-ring" />}
              <MarkerShape m={m} />
              <text className={`mk-label side-${m.side} kind-${m.kind}`} x={left ? -3.2 : 3.2} y={0.9} textAnchor={left ? "end" : "start"}>
                {m.label}{aged && <tspan className="mk-age"> · {ageShort(m.ageHours)}</tspan>}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="map-info" aria-live="polite">
        {selMarker && (
          <>
            <strong>{selMarker.label}</strong> <span className="tag">{MARKER_KIND_WORDS[selMarker.kind]}</span>
            <div>{selMarker.strengthText ? `Strength: ${selMarker.strengthText}.` : "Strength unknown."}</div>
            <div className="cap">{markerWords(selMarker)}.</div>
            {selMarker.kind === "stale" && selMarker.driftRadius > 0 && <div className="quiet">The dashed circle shows how far it could have moved since.</div>}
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
            {selPlace.note && <div>{selPlace.note}</div>}
            {selPlace.invented && <div className="quiet">Made up for the campaign.</div>}
          </>
        )}
        {!sel && <span className="quiet">Click a marker, a place or a river crossing to see what Charles knows of it.</span>}
      </div>

      <ul className="map-legend" aria-label="Key">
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
