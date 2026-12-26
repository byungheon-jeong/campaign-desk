import type { Intent, ViewUnit } from "@desk/contracts";
import { FATIGUE_WORDS, ammoWords, foodWords, gameTimeWords } from "../words.ts";

export function IntentCard({ intent }: { intent: Intent }) {
  return (
    <section className="card intent">
      <h3>Commander's intent</h3>
      <p className="intent-headline">{intent.headline}</p>
      <ul>{intent.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
      <p className="quiet">From {intent.from}, {gameTimeWords(intent.givenAt)}.</p>
    </section>
  );
}

function menByArm(u: ViewUnit) {
  const parts = u.composition.filter((c) => c.men > 0);
  if (parts.length === 0) return <>{u.totalMen.toLocaleString("en-GB")}</>;
  return <>{parts.map((c, i) => <span key={i} className="arm">{c.men.toLocaleString("en-GB")} {c.arm}</span>)}</>;
}

export function ForceTable({ units, standingOrders }: { units: ViewUnit[]; standingOrders: string[] }) {
  return (
    <section className="card force">
      <h3>His own force</h3>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Unit</th><th>Men</th><th className="num">Guns</th><th>Place</th><th>Posture</th><th>Ammunition</th><th>Food</th></tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.id} className={u.underEye ? "" : "by-report"}>
                <td>
                  <div className="unit-name">{u.name}</div>
                  {u.commander && <div className="quiet">{u.commander}</div>}
                  {!u.underEye && <div className="asof">As of {gameTimeWords(u.asOf)}</div>}
                </td>
                <td className="men">{menByArm(u)}</td>
                <td className="num">{u.guns || "–"}</td>
                <td>{u.placeName}{u.positionNote && <div className="quiet">{u.positionNote}</div>}</td>
                <td>{u.posture}<div className="quiet">{FATIGUE_WORDS[u.fatigue] ?? ""}</div></td>
                <td>{ammoWords(u.ammoPct)}</td>
                <td>{foodWords(u.foodDays)}</td>
              </tr>
            ))}
            {units.length === 0 && <tr><td colSpan={7} className="quiet">He commands nobody at present.</td></tr>}
          </tbody>
        </table>
      </div>
      {standingOrders.length > 0 && (
        <div className="standing">
          <h4>Standing orders</h4>
          <ul>{standingOrders.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
