/** Shared pieces for things looked up in real sources: source links, and the step before a spoiler is opened. */
import { useState } from "react";
import type { MemoryEntry } from "@desk/contracts";
import type { Api } from "../api.ts";

/** Only plain web addresses become links. Anything else is shown as words. */
export function safeHref(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function SourceList({ sources }: { sources: Array<{ title: string; url: string; quote?: string }> }) {
  if (sources.length === 0) return null;
  return (
    <div className="sources">
      <span className="sources-head">Sources</span>
      <ul>
        {sources.map((s, i) => {
          const href = safeHref(s.url);
          const title = s.title.trim() || s.url;
          return (
            <li key={i}>
              {href ? <a href={href} target="_blank" rel="noopener noreferrer">{title}</a> : <span>{title}</span>}
              {href && <span className="quiet"> ({new URL(href).hostname.replace(/^www\./, "")})</span>}
              {s.quote && <span className="source-quote"> “{s.quote}”</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The notice on a closed spoiler, and the two-step control that opens it. */
export function SpoilerGate({ onOpen, busy }: { onOpen: () => Promise<void>; busy?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function open() {
    setOpening(true);
    setError(null);
    try {
      await onOpen();
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The note could not be opened.");
    } finally {
      setOpening(false);
    }
  }
  return (
    <div className="spoiler">
      <p className="spoiler-notice"><b>Kept closed.</b> The full note tells what really happened next, and could spoil the game.</p>
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label="Confirm opening the full note">
          <p>This is real history from after the story's present date. Once read, it cannot be unread. The game itself does not change.</p>
          <button type="button" className="btn danger" disabled={busy || opening} onClick={() => void open()}>{opening ? "Opening…" : "Yes, open the full note"}</button>
          <button type="button" className="btn" disabled={opening} onClick={() => setConfirming(false)}>Keep it closed</button>
        </div>
      ) : (
        <button type="button" className="btn link" disabled={busy} onClick={() => setConfirming(true)}>Open it anyway</button>
      )}
      {error && <p className="bad-text" role="alert">{error}</p>}
    </div>
  );
}

/**
 * Opens the full note behind a spoiler answer. The answer and its note should share an id;
 * if the server files them apart, the spoiler note filed at the same moment is taken instead.
 */
export async function openNoteFor(api: Api, entry: { id: string; at: string }): Promise<MemoryEntry> {
  try {
    return (await api.openNote(entry.id)).note;
  } catch (first) {
    let closed: MemoryEntry[];
    try {
      closed = (await api.notes()).notes.filter((n) => n.spoiler);
    } catch {
      throw first;
    }
    const asked = Date.parse(entry.at);
    const near = closed
      .map((n) => ({ n, gap: Math.abs(Date.parse(n.createdAt) - asked) }))
      .filter((x) => Number.isFinite(x.gap) && x.gap < 5 * 60 * 1000)
      .sort((a, b) => a.gap - b.gap)[0];
    if (!near) throw new Error("The full note could not be found from here. Look for it in the Notes drawer.");
    return (await api.openNote(near.n.id)).note;
  }
}

/** "2026-12-20T18:12:00Z" → "20 December 2026" */
export function filedWords(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}
