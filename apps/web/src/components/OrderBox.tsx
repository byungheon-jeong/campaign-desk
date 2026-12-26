import { useState } from "react";
import type { MemoryEntry, QAEntry, ReadBack } from "@desk/contracts";
import { Markdown } from "./Markdown.tsx";
import { SourceList, SpoilerGate } from "./Research.tsx";

const MODE_LABEL: Record<QAEntry["mode"], string> = { charles: "Charles knows", outside: "Outside the story", reveal: "Hidden truth", research: "Looked up, outside the story" };

export function AskThread({ entries, busy, onReveal, onOpenNote, looking }: {
  entries: QAEntry[]; busy: boolean; onReveal: (question: string) => void;
  /** Fetches the full note behind a spoiler answer, once the player has confirmed. */
  onOpenNote: (entry: QAEntry) => Promise<MemoryEntry>;
  /** A question being looked up now, shown at the foot of the thread until its answer comes. */
  looking?: string | null;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [opened, setOpened] = useState<Record<string, MemoryEntry>>({});
  if (entries.length === 0 && !looking) return null;
  const revealed = new Set(entries.filter((e) => e.mode === "reveal").map((e) => e.question));
  return (
    <ol className="thread" aria-label="Questions asked this turn">
      {entries.map((e) => (
        <li key={e.id} className={`qa qa-${e.mode}`}>
          <p className="qa-q">{e.question}</p>
          <div className="qa-a">
            <span className="qa-label">{MODE_LABEL[e.mode]}</span>
            {e.mode === "reveal" && <span className="qa-note">Charles does not know this.</span>}
            <Markdown text={e.answer} />
            {e.mode === "research" && <SourceList sources={e.sources ?? []} />}
            {e.mode === "research" && e.spoiler && (
              opened[e.id] ? (
                <div className="full-note">
                  <span className="qa-label spoiled">The full note: what really happened</span>
                  <Markdown text={opened[e.id]!.text} />
                  <SourceList sources={opened[e.id]!.sources ?? []} />
                </div>
              ) : (
                <SpoilerGate busy={busy} onOpen={async () => { const note = await onOpenNote(e); setOpened((o) => ({ ...o, [e.id]: note })); }} />
              )
            )}
          </div>
          {e.suggestOutside && e.mode !== "reveal" && !revealed.has(e.question) && (
            confirming === e.id ? (
              <div className="confirm" role="alertdialog" aria-label="Confirm stepping outside the story">
                <p>This shows what Charles cannot know. Once read, it cannot be unread. The turn itself does not change.</p>
                <button type="button" className="btn danger" disabled={busy} onClick={() => { setConfirming(null); onReveal(e.question); }}>Show me the hidden truth</button>
                <button type="button" className="btn" onClick={() => setConfirming(null)}>Stay in the story</button>
              </div>
            ) : (
              <button type="button" className="btn link" disabled={busy} onClick={() => setConfirming(e.id)}>Step outside for the hidden truth</button>
            )
          )}
        </li>
      ))}
      {looking && (
        <li className="qa qa-research qa-looking" aria-live="polite">
          <p className="qa-q">{looking}</p>
          <p className="stage"><span className="pulse" aria-hidden="true" />Looking it up in real sources… This can take a minute. The clock does not move.</p>
        </li>
      )}
    </ol>
  );
}

export function ReadBackCard({ readBack, revision, busy, onCommit, onChange, onCancel }: {
  readBack: ReadBack; revision: number; busy: boolean; onCommit: () => void; onChange: () => void; onCancel: () => void;
}) {
  return (
    <section className="card readback" aria-label="Read-back of the order">
      <h3>Read-back{revision > 1 ? `, version ${revision}` : ""}</h3>
      <p className="restated">{readBack.restated}</p>
      {readBack.tasks.length > 0 && (
        <table className="tasks">
          <thead><tr><th>Who</th><th>Task</th></tr></thead>
          <tbody>
            {readBack.tasks.map((t, i) => (
              <tr key={i}>
                <td>{t.who}</td>
                <td>
                  {t.what}
                  {(t.where || t.when || t.condition) && (
                    <div className="quiet">{[t.where && `At ${t.where}`, t.when, t.condition].filter(Boolean).join(". ")}.</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p><b>Charles himself:</b> {readBack.characterLocation}</p>
      {readBack.assumptions.length > 0 && (
        <div className="assumptions">
          <b>Taken as read</b>
          <ul>{readBack.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      )}
      {readBack.question && <p className="rb-question"><b>One question:</b> {readBack.question} <span className="quiet">Press Change to answer it in the order, or commit as it stands.</span></p>}
      {readBack.warning && (
        <blockquote className="rb-warning">
          <b>{readBack.warning.speaker}:</b> {readBack.warning.text}
        </blockquote>
      )}
      <p className="quiet">No dice have been thrown. They are thrown once, when he commits.</p>
      <div className="actions">
        <button type="button" className="btn primary" disabled={busy} onClick={onCommit}>Commit</button>
        <button type="button" className="btn" disabled={busy} onClick={onChange}>Change</button>
        <button type="button" className="btn link" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

export function OrderBox({ text, onText, busy, pending, onAsk, onLookUp, onOrder, changing }: {
  text: string; onText: (t: string) => void; busy: boolean; pending: string | null; onAsk: () => void; onLookUp: () => void; onOrder: () => void; changing: boolean;
}) {
  const empty = text.trim().length === 0;
  return (
    <form className="orderbox" onSubmit={(e) => { e.preventDefault(); if (!empty && !busy) onOrder(); }}>
      <label htmlFor="order-text">{changing ? "Change the order" : "A question, or his orders"}</label>
      <textarea id="order-text" rows={3} value={text} disabled={busy} placeholder={"“A and C”, or in his own words. Asking costs no time."}
                onChange={(e) => onText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !empty && !busy) { e.preventDefault(); onOrder(); } }} />
      <div className="actions">
        <button type="button" className="btn" disabled={busy || empty} onClick={onAsk}>{pending === "ask" ? "Asking…" : "Ask"}</button>
        <button type="button" className="btn" disabled={busy || empty} onClick={onLookUp} title="Search real sources, outside the story. Slower than asking.">{pending === "research" ? "Looking it up…" : "Look it up"}</button>
        <button type="submit" className="btn primary" disabled={busy || empty}>{pending === "draft" ? "Reading it back…" : "Give orders"}</button>
        <span className="quiet hint">Asking and looking up never move the clock. Orders are read back before anything happens.</span>
      </div>
    </form>
  );
}
