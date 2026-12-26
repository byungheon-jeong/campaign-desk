import { useState } from "react";
import type { Option, Situation } from "@desk/contracts";
import { Markdown } from "./Markdown.tsx";

const SEEN_KEY = "desk.recapSeen";

function seen(turnId: string): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === turnId;
  } catch {
    return false;
  }
}

/** Open when the turn is new to this reader; stays shut once he has closed it. */
export function Recap({ turnId, text }: { turnId: string; text: string }) {
  const [open, setOpen] = useState(() => !seen(turnId));
  return (
    <details className="recap" open={open} onToggle={(e) => {
      const now = (e.currentTarget as HTMLDetailsElement).open;
      setOpen(now);
      if (!now) {
        try {
          window.localStorage.setItem(SEEN_KEY, turnId);
        } catch {
          /* private mode: nothing to remember */
        }
      }
    }}>
      <summary>How we got here</summary>
      <p>{text}</p>
    </details>
  );
}

function KnowList({ title, items, cls }: { title: string; items: string[]; cls: string }) {
  return (
    <div className={`know ${cls}`}>
      <h4>{title}</h4>
      {items.length ? <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="quiet">Nothing.</p>}
    </div>
  );
}

export function OptionCard({ option, recommended, onPick, disabled }: { option: Option; recommended: boolean; onPick: (key: string) => void; disabled?: boolean }) {
  return (
    <button type="button" className={`option${recommended ? " recommended" : ""}`} onClick={() => onPick(option.key)} disabled={disabled}
            title={`Add ${option.key} to the order`}>
      <span className="option-key">{option.key}</span>
      <span className="option-body">
        <span className="option-title">{option.title}</span>
        <span className="option-plan">{option.plan}</span>
        <span className="option-gr"><b>Gain</b> {option.gain}</span>
        <span className="option-gr"><b>Risk</b> {option.risk}</span>
      </span>
    </button>
  );
}

export function SituationPanel({ turnId, situation, onPick, disabled }: { turnId: string; situation: Situation; onPick: (key: string) => void; disabled?: boolean }) {
  const rec = situation.recommendation;
  return (
    <>
      <h2 className="headline">{situation.headline}</h2>
      <Recap key={turnId} turnId={turnId} text={situation.recap} />
      <Markdown text={situation.scene} className="scene" />
      <div className="knows">
        <KnowList title="Knows" items={situation.knows} cls="k" />
        <KnowList title="Suspects" items={situation.suspects} cls="s" />
        <KnowList title="Doesn't know" items={situation.unknown} cls="u" />
      </div>
      <section className="options" aria-label="Options">
        <h3>What could he do?</h3>
        <div className="option-list">
          {situation.options.map((o) => <OptionCard key={o.key} option={o} recommended={rec?.key === o.key} onPick={onPick} disabled={disabled} />)}
        </div>
        {rec && <p className="recommendation"><b>{rec.speaker}</b> would take <b>{rec.key}</b>. {rec.why}</p>}
        <p className="quiet">Click a card to add its letter to the order, combine several, or write his own.</p>
      </section>
    </>
  );
}
