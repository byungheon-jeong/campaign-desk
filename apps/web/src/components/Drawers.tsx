import { useEffect, useState, type ReactNode } from "react";
import type { Letter, PlayerView, TurnPublic, ViewBelief } from "@desk/contracts";
import type { Api } from "../api.ts";
import { gameTimeWords, sourcedWords } from "../words.ts";
import { DigestLines, RollsTable } from "./Rolls.tsx";

export type DrawerName = "reports" | "letters" | "people" | "journal" | "settings";

export function Drawer({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="drawer-wrap">
      <div className="drawer-shade" onClick={onClose} />
      <aside className={`drawer${wide ? " wide" : ""}`} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

function BeliefItem({ b }: { b: ViewBelief }) {
  const s = b.strength;
  return (
    <li className="belief">
      <p>{b.statement}</p>
      <p className="quiet cap">
        {sourcedWords({ ageHours: b.ageHours, source: b.source, confidence: b.confidence, seen: b.basis === "saw" })}
        {b.basis === "inferred" ? "; his own inference" : ""}.
        {b.placeName ? ` At ${b.placeName}.` : ""}
        {s ? ` Strength about ${s.best.toLocaleString("en-GB")} (between ${s.low.toLocaleString("en-GB")} and ${s.high.toLocaleString("en-GB")}).` : ""}
      </p>
    </li>
  );
}

export function Reports({ beliefs }: { beliefs: ViewBelief[] }) {
  const lost = beliefs.filter((b) => b.state === "lost");
  const stale = beliefs.filter((b) => b.state !== "lost" && b.stale);
  const current = beliefs.filter((b) => b.state !== "lost" && !b.stale);
  const group = (title: string, note: string, items: ViewBelief[], cls: string) => (
    <section className={`report-group ${cls}`}>
      <h3>{title} <span className="count">{items.length}</span></h3>
      <p className="quiet">{note}</p>
      {items.length ? <ul>{items.map((b) => <BeliefItem key={b.id} b={b} />)}</ul> : <p className="quiet">None.</p>}
    </section>
  );
  return (
    <>
      {group("Current", "Fresh enough to act on.", current, "current")}
      {group("Stale", "Old reports. The truth may have moved on.", stale, "stale")}
      {group("Lost", "He knows he has lost track of these.", lost, "lost")}
    </>
  );
}

export function Letters({ letters }: { letters: Letter[] }) {
  if (letters.length === 0) return <p className="quiet">No letters have reached him.</p>;
  const sorted = [...letters].sort((a, b) => (b.arrivedAt ?? b.dueAt).localeCompare(a.arrivedAt ?? a.dueAt));
  return (
    <ul className="letters">
      {sorted.map((l) => (
        <li key={l.id}>
          <details>
            <summary>
              <span className="letter-from">{l.from} to {l.to}</span>
              <span className="letter-sum">{l.summary}</span>
              <span className="quiet">Written {gameTimeWords(l.writtenAt)}{l.arrivedAt ? `; arrived ${gameTimeWords(l.arrivedAt)}` : ""}</span>
            </summary>
            <p className="letter-body">{l.body}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function People({ people }: { people: PlayerView["people"] }) {
  if (people.length === 0) return <p className="quiet">Nobody of note.</p>;
  const sides: Array<[string, string]> = [["allied", "His own side"], ["french", "The French"], ["neutral", "Others"]];
  return (
    <>
      {sides.map(([side, title]) => {
        const group = people.filter((p) => p.side === side);
        if (group.length === 0) return null;
        return (
          <section key={side} className="people-group">
            <h3>{title}</h3>
            <ul className="people">
              {group.map((p) => (
                <li key={p.id}>
                  <b>{p.name}</b>{p.status !== "well" && <span className="tag warn">{p.status}</span>}
                  <div>{p.role}</div>
                  <div className="quiet">{p.where}{p.note ? `. ${p.note}` : ""}</div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

export function Journal({ api }: { api: Api }) {
  const [turns, setTurns] = useState<TurnPublic[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.journal().then((j) => live && setTurns(j.turns), (e: unknown) => live && setError(e instanceof Error ? e.message : "The journal could not be read."));
    return () => {
      live = false;
    };
  }, [api]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!turns) return <p className="quiet">Opening the journal…</p>;
  if (turns.length === 0) return <p className="quiet">No turns are finished yet.</p>;
  return (
    <ol className="journal">
      {[...turns].reverse().map((t) => (
        <li key={t.id}>
          <details open={t === turns[turns.length - 1]}>
            <summary>
              <span className="j-when">{gameTimeWords(t.startedAt)}</span>
              <span className="j-head">{t.situation.headline}</span>
            </summary>
            {t.order ? (
              <p><b>Order:</b> {t.order.readBack.restated}
                {t.order.rawText && t.order.rawText !== t.order.readBack.restated && <span className="quiet"> In his words: “{t.order.rawText}”</span>}
              </p>
            ) : <p className="quiet">No order was recorded.</p>}
            {t.digest && (
              <>
                <RollsTable rolls={t.digest.rolls} />
                <DigestLines digest={t.digest} />
              </>
            )}
          </details>
        </li>
      ))}
    </ol>
  );
}
