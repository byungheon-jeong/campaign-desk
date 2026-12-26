/** The strategic sheet: the war at large, its politics, and how this timeline differs from real history. */
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import type { Strategic } from "@desk/contracts";
import { hits, isClosed, linePath, projection, textWidth, type Box } from "../geo.ts";
import { gameTimeWords } from "../words.ts";
import { Markdown } from "./Markdown.tsx";

type Power = Strategic["powers"][number];
type Tide = Strategic["fronts"][number]["tide"];

const STANCE_WORDS: Record<Power["stance"], string> = {
  french_empire: "French Empire", french_ally: "Allied to France", at_war_with_france: "At war with France",
  neutral: "Neutral", occupied: "Occupied", in_revolt: "In revolt",
};
const STANCE_ORDER: Array<Power["stance"]> = ["at_war_with_france", "in_revolt", "french_empire", "french_ally", "occupied", "neutral"];
const TIDE_WORDS: Record<Tide, string> = { allied: "Running the allies' way", french: "Running the French way", even: "In the balance", quiet: "Quiet" };
const BASIS_WORDS = { settled: "Settled", played: "Played", estimate: "Estimate" } as const;
const BASIS_MEANS = { settled: "ruled by the player", played: "a result played on from", estimate: "the figures are rough" } as const;
const EW = 120;

function PowerMark({ stance }: { stance: Power["stance"] }) {
  switch (stance) {
    case "french_empire": return <rect className="pw-mark" x={-1.5} y={-1.5} width={3} height={3} />;
    case "french_ally": return <rect className="pw-mark pw-hollow" x={-1.4} y={-1.4} width={2.8} height={2.8} />;
    case "occupied": return <g><rect className="pw-mark pw-hollow" x={-1.4} y={-1.4} width={2.8} height={2.8} /><path className="pw-bar" d="M -1.4 1.4 L 1.4 -1.4" /></g>;
    case "at_war_with_france": return <circle className="pw-mark" r={1.7} />;
    case "in_revolt": return <path className="pw-mark" d="M 0 -2 L 1.9 1.4 L -1.9 1.4 Z" />;
    default: return <circle className="pw-mark pw-hollow" r={1.5} />;
  }
}

function TideMark({ tide }: { tide: Tide }) {
  // A small balance: the pointer leans to the side the front is running for.
  const x = tide === "allied" ? -6 : tide === "french" ? 6 : 0;
  return (
    <svg viewBox="-10 -4 20 8" className={`tide-mark tide-${tide}`} aria-hidden="true">
      <path className="tm-bar" d="M -8 0 H 8" />
      <path className="tm-tick" d="M 0 -1.6 V 1.6" />
      {tide === "quiet" ? <circle className="tm-quiet" r={1.4} /> : <circle className="tm-pin" cx={x} r={2.4} />}
    </svg>
  );
}

function EuropeMap({ s }: { s: Strategic }) {
  const [sel, setSel] = useState<string | null>(null);
  const bounds = useMemo(() => {
    if (s.europe) return s.europe.bounds;
    const lons = s.powers.map((p) => p.lon), lats = s.powers.map((p) => p.lat);
    return { west: Math.min(...lons) - 5, east: Math.max(...lons) + 5, south: Math.min(...lats) - 4, north: Math.max(...lats) + 4 };
  }, [s.europe, s.powers]);
  const proj = useMemo(() => projection(bounds, EW), [bounds]);
  const lay = useMemo(() => {
    const taken: Box[] = s.powers.map((p) => { const [x, y] = proj.to(p.lon, p.lat); return { x0: x - 2, y0: y - 2, x1: x + 2, y1: y + 2 }; });
    return s.powers.map((p, i) => {
      const [x, y] = proj.to(p.lon, p.lat);
      const size = 2.2;
      const w = textWidth(p.name, size, true), h = size * 1.2;
      const tries: Array<{ box: Box; tx: number; ty: number; anchor: "start" | "end" | "middle" }> = [
        { box: { x0: x + 2.4, y0: y - h / 2, x1: x + 2.6 + w, y1: y + h / 2 }, tx: x + 2.6, ty: y + size * 0.36, anchor: "start" },
        { box: { x0: x - w / 2, y0: y + 2.2, x1: x + w / 2, y1: y + 2.2 + h }, tx: x, ty: y + 2.3 + size * 0.85, anchor: "middle" },
        { box: { x0: x - w / 2, y0: y - 2.4 - h, x1: x + w / 2, y1: y - 2.4 }, tx: x, ty: y - 2.8, anchor: "middle" },
        { box: { x0: x - 2.6 - w, y0: y - h / 2, x1: x - 2.4, y1: y + h / 2 }, tx: x - 2.6, ty: y + size * 0.36, anchor: "end" },
      ];
      const fit = tries.find((t) => t.box.x0 > 0.5 && t.box.x1 < EW - 0.5 && t.box.y0 > 0.5 && t.box.y1 < proj.H - 0.5 && !taken.some((b, j) => j !== i && hits(t.box, b, 0.2))) ?? tries[0]!;
      taken.push(fit.box);
      return { p, x, y, ...fit };
    });
  }, [s.powers, proj]);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const lands = useMemo(() => (s.europe?.lands ?? []).map((l) => {
    const power = l.powerId ? s.powers.find((p) => p.id === l.powerId) : undefined;
    return { name: l.name, power, d: l.rings.map((ring) => linePath(ring.map(([lon, lat]) => proj.to(lon, lat)), true)).join(" ") };
  }), [s.europe?.lands, s.powers, proj]);
  const shaded = lands.length > 0;
  const chosen = s.powers.find((p) => p.id === sel);
  const present = STANCE_ORDER.filter((st) => s.powers.some((p) => p.stance === st));
  const keyPick = (id: string) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(id); } };
  return (
    <figure className="eu">
      <svg viewBox={`0 0 ${EW} ${proj.H.toFixed(2)}`} role="img" aria-label="The powers of Europe and where each stands" onClick={() => setSel(null)}>
        <rect className="eu-sea" x={0} y={0} width={EW} height={proj.H} />
        <defs>
          <pattern id={`occ${uid}`} className="eu-hatch pw-occupied" width={1.6} height={1.6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect className="eu-hatch-bg" width={1.6} height={1.6} /><rect className="eu-hatch-bar" width={0.7} height={1.6} />
          </pattern>
          <pattern id={`rev${uid}`} className="eu-hatch pw-in_revolt" width={1.6} height={1.6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect className="eu-hatch-bg" width={1.6} height={1.6} /><rect className="eu-hatch-bar" width={0.7} height={1.6} />
          </pattern>
        </defs>
        {(s.europe?.coast ?? []).map((ring, i) => (
          <path key={i} className={isClosed(ring) ? `eu-land${shaded ? " eu-under" : ""}` : "eu-coast"} d={linePath(ring.map(([lon, lat]) => proj.to(lon, lat)), isClosed(ring))} />
        ))}
        {lands.map((l, i) => {
          const st = l.power?.stance;
          const fill = st === "occupied" ? `url(#occ${uid})` : st === "in_revolt" ? `url(#rev${uid})` : undefined;
          return (
            <path key={`${l.name}:${i}`} className={`eu-shade eu-st-${st ?? "none"}${l.power && sel === l.power.id ? " on" : ""}`} d={l.d} style={fill ? { fill } : undefined}
                  onClick={l.power ? (e) => { e.stopPropagation(); setSel(l.power!.id); } : undefined}>
              <title>{l.power ? `${l.name}: ${l.power.name}, ${STANCE_WORDS[l.power.stance].toLowerCase()}` : l.name}</title>
            </path>
          );
        })}
        {shaded && (s.europe?.coast ?? []).map((ring, i) => (
          <path key={`c${i}`} className="eu-coast eu-coast-top" d={linePath(ring.map(([lon, lat]) => proj.to(lon, lat)), isClosed(ring))} />
        ))}
        {lay.map(({ p, x, y, tx, ty, anchor }) => (
          <g key={p.id} className={`pw pw-${p.stance}${sel === p.id ? " on" : ""}`} tabIndex={0} role="button" aria-label={`${p.name}: ${STANCE_WORDS[p.stance]}. ${p.note}`}
             onClick={(e) => { e.stopPropagation(); setSel(p.id); }} onKeyDown={keyPick(p.id)}>
            <title>{`${p.name}: ${STANCE_WORDS[p.stance].toLowerCase()}. ${p.note}`}</title>
            <circle className="hit" cx={x} cy={y} r={3.2} />
            <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}><PowerMark stance={p.stance} /></g>
            <text className="pw-name" x={tx} y={ty} textAnchor={anchor}>{p.name}</text>
          </g>
        ))}
        <rect className="eu-frame" x={0.15} y={0.15} width={EW - 0.3} height={proj.H - 0.3} />
      </svg>
      <ul className="map-legend eu-legend" aria-label="Key to the powers">
        {present.map((st) => (
          <li key={st} className={`pw pw-${st}`}>
            {shaded && <svg viewBox="-4 -3 8 6" className="eu-swatch" aria-hidden="true"><rect className={`eu-shade eu-st-${st}`} x={-3.6} y={-2.6} width={7.2} height={5.2} style={st === "occupied" ? { fill: `url(#occ${uid})` } : st === "in_revolt" ? { fill: `url(#rev${uid})` } : undefined} /></svg>}
            <svg viewBox="-3 -3 6 6" aria-hidden="true"><PowerMark stance={st} /></svg>{STANCE_WORDS[st]}
          </li>
        ))}
      </ul>
      {s.europe?.credit && <div className="eu-credit">{s.europe.credit}</div>}
      <div className="eu-info" aria-live="polite">
        {chosen ? <><strong>{chosen.name}</strong> <span className="tag">{STANCE_WORDS[chosen.stance]}</span><div>{chosen.note}</div></> : <span className="quiet">Click a power to see where it stands.</span>}
      </div>
    </figure>
  );
}

export function StrategicSheet({ strategic: s, who }: { strategic: Strategic; who: string }) {
  const [q, setQ] = useState("");
  const all = useMemo(() => [...s.divergences].sort((a, b) => a.sortDate.localeCompare(b.sortDate)), [s.divergences]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((d) => {
    const hay = `${d.when} ${d.topic} ${d.otl} ${d.ittl} ${d.consequence ?? ""} ${BASIS_WORDS[d.basis]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return (
    <div className="st">
      <div className="st-top">
        <div className="st-words">
          <p className="quiet">The war at large, as things stood on {gameTimeWords(s.asOf)}.</p>
          <h2 className="headline st-headline">{s.headline}</h2>
          <Markdown text={s.summary} className="st-summary md" />
          {s.watch.length > 0 && (
            <section className="st-watch">
              <h3>What to watch</h3>
              <ul>{s.watch.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </section>
          )}
        </div>
        {s.powers.length > 0 && <EuropeMap s={s} />}
      </div>

      {s.fronts.length > 0 && (
        <section className="st-section">
          <h3>The fronts</h3>
          <ul className="st-cards">
            {s.fronts.map((f) => (
              <li key={f.id} className={`card front tide-${f.tide}`}>
                <div className="front-head"><strong>{f.name}</strong><span className="tide"><TideMark tide={f.tide} />{TIDE_WORDS[f.tide]}</span></div>
                <p>{f.situation}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {s.politics.length > 0 && (
        <section className="st-section">
          <h3>Politics, place by place</h3>
          <ul className="st-cards">
            {s.politics.map((p) => (
              <li key={p.id} className="card pol">
                <div className="pol-place">{p.place}</div>
                <strong className="pol-title">{p.title}</strong>
                <p>{p.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="st-section dv" aria-labelledby="dv-title">
        <div className="dv-head">
          <div>
            <span className="qa-label dv-flag">Outside the story</span>
            <h3 id="dv-title">How this timeline differs from real history</h3>
            <p className="quiet">This is the player's knowledge, not {who}'s. Real history is given only up to the campaign's present date.</p>
          </div>
          <div className="dv-filter">
            <label htmlFor="dv-q">Filter</label>
            <input id="dv-q" type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="A name, a place, a year…" />
            <span className="quiet" aria-live="polite">{shown.length === all.length ? `${all.length} ${all.length === 1 ? "difference" : "differences"}` : `${shown.length} of ${all.length}`}</span>
          </div>
        </div>
        {all.length === 0 ? <p className="quiet">Nothing has been recorded yet.</p> : (
          <div className="dv-scroll" tabIndex={0} role="region" aria-label="Differences from real history, oldest first">
            <table className="dv-table">
              <thead>
                <tr><th className="dv-when">When</th><th className="dv-what">What</th><th>In real history</th><th>In this timeline</th><th>What followed</th><th className="dv-basis"><span className="sr">Standing</span></th></tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id}>
                    <td className="dv-when">{d.when}</td>
                    <td className="dv-what">{d.topic}</td>
                    <td>{d.otl}</td>
                    <td className="dv-ittl">{d.ittl}</td>
                    <td className="dv-then">{d.consequence ?? ""}</td>
                    <td className="dv-basis"><span className={`tag basis-${d.basis}`} title={BASIS_MEANS[d.basis]}>{BASIS_WORDS[d.basis]}</span></td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={6} className="quiet">Nothing matches.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <p className="quiet dv-key"><b>Settled</b>: {BASIS_MEANS.settled}. <b>Played</b>: {BASIS_MEANS.played}. <b>Estimate</b>: {BASIS_MEANS.estimate}.</p>
      </section>
    </div>
  );
}
