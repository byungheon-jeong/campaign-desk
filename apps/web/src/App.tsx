import { useCallback, useEffect, useRef, useState } from "react";
import type { MemoryEntry, PlayerDigest, PublicRolls, QAEntry, ServerEvent, SettingsPublic, StateResponse } from "@desk/contracts";
import type { Api } from "./api.ts";
import { isMock } from "./api.ts";
import { daylightWords } from "./words.ts";
import { MapSketch } from "./components/MapSketch.tsx";
import { Operational } from "./components/Operational.tsx";
import { StrategicSheet } from "./components/Strategic.tsx";
import { shortName } from "./mapLayout.ts";
import { ForceTable, IntentCard } from "./components/Force.tsx";
import { SituationPanel } from "./components/Situation.tsx";
import { AskThread, OrderBox, ReadBackCard } from "./components/OrderBox.tsx";
import { Resolving, type ResolvingState } from "./components/Resolving.tsx";
import { DigestLines, RollsTable, sealedWords } from "./components/Rolls.tsx";
import { Chronicle, Drawer, Journal, Letters, Notes, People, Reports, type DrawerName } from "./components/Drawers.tsx";
import { openNoteFor } from "./components/Research.tsx";
import { SettingsPanel } from "./components/Settings.tsx";

type Pending = "ask" | "research" | "draft" | "commit" | "cancel" | "retry" | null;
type LastResolution = { rolls: PublicRolls; digest: PlayerDigest };

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const MID_TURN = new Set(["committed", "planned", "rolled"]);

/** If a page is opened while a turn is being worked out or has stopped, pick up where it is. */
function resolvingFrom(s: StateResponse): ResolvingState | null {
  const t = s.turn;
  if (!s.busy && !t.error && !MID_TURN.has(t.state)) return null;
  return {
    stage: s.busy ? "Working out what happens" : "Waiting",
    rolls: s.publicRolls ?? t.digest?.rolls,
    digest: t.digest,
    scene: "",
    error: t.error ?? (!s.busy ? { stage: t.state, message: "The turn was interrupted before it finished.", retryable: true } : undefined),
  };
}

type Sheet = "tactical" | "operational" | "strategic";
const SHEETS: Array<{ id: Sheet; label: string; what: string }> = [
  { id: "tactical", label: "Tactical", what: "The ground he stands on, under fog of war" },
  { id: "operational", label: "Operational", what: "The campaign as a whole and where the armies are heading" },
  { id: "strategic", label: "Strategic", what: "The war, its politics, and how this timeline differs from real history" },
];

function SheetTabs({ sheet, onSheet }: { sheet: Sheet; onSheet: (s: Sheet) => void }) {
  return (
    <div className="sheet-tabs" role="tablist" aria-label="Which sheet to show">
      {SHEETS.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={sheet === t.id} title={t.what} onClick={() => onSheet(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}

function appendKey(text: string, key: string): string {
  const t = text.trimEnd();
  if (t === "") return key;
  return /[A-Za-z0-9]$/.test(t) ? `${t} and ${key}` : `${t} ${key}`;
}

export function App({ api }: { api: Api }) {
  const [state, setState] = useState<StateResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [resolving, setResolving] = useState<ResolvingState | null>(null);
  const [last, setLast] = useState<LastResolution | null>(null);
  const [drawer, setDrawer] = useState<DrawerName | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [filed, setFiled] = useState<Array<{ id: string; title: string; spoiler: boolean }>>([]);
  // Which sheet is up. Kept here, in memory, so it stays put from turn to turn.
  const [sheet, setSheet] = useState<Sheet>("tactical");
  const orderRef = useRef<HTMLDivElement | null>(null);

  const adopt = useCallback((s: StateResponse) => {
    setState(s);
    setResolving(resolvingFrom(s));
  }, []);

  const load = useCallback(() => {
    setLoadError(null);
    api.state().then(adopt, (e: unknown) => setLoadError(errText(e)));
  }, [api, adopt]);

  useEffect(load, [load]);

  useEffect(() => {
    const onEvent = (e: ServerEvent) => {
      const blank: ResolvingState = { stage: "Working out what happens", scene: "" };
      switch (e.type) {
        case "stage":
          setResolving((r) => ({ ...(r ?? blank), stage: e.label, error: undefined }));
          break;
        case "rolls":
          setLast({ rolls: e.rolls, digest: e.digest });
          setResolving((r) => ({ ...(r ?? blank), rolls: e.rolls, digest: e.digest }));
          break;
        case "scene_delta":
          setResolving((r) => ({ ...(r ?? blank), scene: (r?.scene ?? "") + e.text }));
          break;
        case "state":
          setState(e.state);
          setResolving(resolvingFrom(e.state));
          setText("");
          setChanging(false);
          setPending(null);
          setActionError(null);
          break;
        case "note":
          setFiled((f) => [...f.filter((n) => n.id !== e.id), { id: e.id, title: e.title, spoiler: e.spoiler }].slice(-3));
          break;
        case "error":
          setPending(null);
          setResolving((r) => ({ ...(r ?? blank), error: { stage: e.stage, message: e.message, retryable: e.retryable } }));
          break;
      }
    };
    return api.subscribe(onEvent);
  }, [api]);

  // Safety net: if the event stream drops while a turn is being worked out, ask for the state now and then.
  const waiting = resolving !== null && !resolving.error;
  const turnId = state?.turn.id;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      api.state().then((s) => {
        if (s.turn.id !== turnId || s.turn.error || (!s.busy && !MID_TURN.has(s.turn.state))) adopt(s);
      }, () => undefined);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [waiting, turnId, api, adopt]);

  if (!state) {
    return (
      <div className="loading">
        {loadError ? (
          <div className="error" role="alert">
            <p><b>The desk could not be opened.</b> {loadError}</p>
            <button type="button" className="btn primary" onClick={load}>Try again</button>
          </div>
        ) : <p className="quiet">Opening the desk…</p>}
      </div>
    );
  }

  const { view, turn } = state;
  const busy = pending !== null || resolving !== null;
  const draft = turn.state === "drafted" ? turn.draft : undefined;
  const showReadBack = draft !== undefined && !changing && resolving === null;

  const addQa = (entry: QAEntry) => setState((s) => (s ? { ...s, turn: { ...s.turn, qa: [...s.turn.qa.filter((q) => q.id !== entry.id), entry] } } : s));

  async function ask(question: string, mode: "auto" | "reveal" | "research") {
    const q = question.trim();
    if (!q) return;
    setPending(mode === "research" ? "research" : "ask");
    if (mode === "research") setLooking(q);
    setActionError(null);
    try {
      const { entry } = await api.ask(q, mode);
      addQa(entry);
      if (mode !== "reveal") setText("");
    } catch (e) {
      setActionError(errText(e));
    } finally {
      setPending(null);
      setLooking(null);
    }
  }
  const openNote = (entry: QAEntry): Promise<MemoryEntry> => openNoteFor(api, entry);
  const openDrawer = (d: DrawerName) => {
    if (d === "notes") setFiled([]);
    setDrawer(d);
  };

  async function giveOrders() {
    const t = text.trim();
    if (!t) return;
    setPending("draft");
    setActionError(null);
    try {
      const s = await api.draft(t);
      setState(s);
      setChanging(false);
      setText("");
    } catch (e) {
      setActionError(errText(e));
    } finally {
      setPending(null);
    }
  }

  async function cancelDraft() {
    setPending("cancel");
    setActionError(null);
    try {
      setState(await api.cancel());
      setChanging(false);
    } catch (e) {
      setActionError(errText(e));
    } finally {
      setPending(null);
    }
  }

  async function commit() {
    if (!draft) return;
    setPending("commit");
    setActionError(null);
    setResolving({ stage: "Order given", scene: "" });
    try {
      await api.commit(draft.revision);
      setState((s) => (s ? { ...s, busy: true, turn: { ...s.turn, state: "committed" } } : s));
    } catch (e) {
      setResolving(null);
      setActionError(errText(e));
    } finally {
      setPending(null);
    }
  }

  async function retry() {
    setPending("retry");
    setResolving((r) => (r ? { ...r, error: undefined, stage: "Trying again" } : r));
    try {
      await api.retry();
    } catch (e) {
      setResolving((r) => ({ ...(r ?? { stage: "", scene: "" }), error: { stage: "retry", message: errText(e), retryable: true } }));
    } finally {
      setPending(null);
    }
  }

  const status = resolving
    ? resolving.error ? "The turn has stopped" : `${resolving.stage}…`
    : last ? `Last turn: ${sealedWords(last.rolls.sealedCount).toLowerCase()}` : "No dice until he commits";
  const orderText = turn.order?.readBack.restated ?? draft?.readBack.restated;
  const tabs = <SheetTabs sheet={sheet} onSheet={setSheet} />;

  return (
    <div className="desk">
      <header className="topbar">
        <div className="tb-main">
          <div className="tb-time">{view.nowText}</div>
          <div className="tb-where">
            {view.character.name} is at {view.character.placeName}{view.character.with ? `, with ${view.character.with}` : ""}.
          </div>
        </div>
        <div className="tb-light" title="Hours of daylight left">{daylightWords(view.hoursOfDaylightLeft)}</div>
        <div className={`tb-status${resolving?.error ? " bad" : ""}`} aria-live="polite" title="Sealed rolls are tests Charles could not observe. Only their number is shown.">
          <span className="tb-status-label">Sealed rolls</span>
          <span>{status}</span>
        </div>
        <nav className="tb-nav" aria-label="Desk drawers">
          <button type="button" className="btn" onClick={() => setDrawer("reports")}>Reports</button>
          <button type="button" className="btn" onClick={() => setDrawer("letters")}>Letters{view.letters.length ? ` (${view.letters.length})` : ""}</button>
          <button type="button" className="btn" onClick={() => setDrawer("people")}>People</button>
          <button type="button" className="btn" onClick={() => setDrawer("journal")}>Journal</button>
          <button type="button" className="btn" onClick={() => openDrawer("chronicle")}>Chronicle</button>
          <button type="button" className="btn" onClick={() => openDrawer("notes")}>Notes{filed.length ? ` (${filed.length} new)` : ""}</button>
          <button type="button" className="btn" onClick={() => setDrawer("settings")}>Settings</button>
        </nav>
      </header>
      {isMock() && <p className="mock-banner">Demonstration data. Nothing here is saved, and no model is being asked.</p>}

      {sheet !== "tactical" && (
        <section className="wide-sheet" aria-label={sheet === "operational" ? "The operational sheet" : "The strategic sheet"}>
          <div className="wide-head">
            {tabs}
            <button type="button" className="btn" onClick={() => setSheet("tactical")}>← Back to the tactical sheet</button>
          </div>
          {sheet === "operational" && (view.theatre
            ? <Operational theatre={view.theatre} onTactical={() => setSheet("tactical")} />
            : <p className="no-sheet">This campaign has no operational sheet yet.</p>)}
          {sheet === "strategic" && (view.strategic
            ? <StrategicSheet strategic={view.strategic} who={shortName(view.character.name)} />
            : <p className="no-sheet">This campaign has no strategic sheet yet.</p>)}
        </section>
      )}

      <main className="columns">
        <div className="col-left">
          {sheet === "tactical" && <MapSketch view={view} tabs={tabs} />}
          <IntentCard intent={view.intent} />
          <ForceTable units={view.ownForce} standingOrders={view.standingOrders} />
        </div>

        <div className="col-right">
          {filed.length > 0 && (
            <ul className="filed" aria-live="polite">
              {filed.map((n) => (
                <li key={n.id}>
                  A note was filed: <button type="button" className="btn link" onClick={() => openDrawer("notes")}>{n.title}</button>
                  {n.spoiler && <span className="quiet"> (kept closed: it tells what happened next)</span>}
                </li>
              ))}
            </ul>
          )}
          {resolving ? (
            <>
              <h2 className="headline">{turn.situation.headline}</h2>
              <Resolving r={resolving} order={orderText} onRetry={() => void retry()} retrying={pending === "retry"} />
            </>
          ) : (
            <>
              {last && (
                <details className="last-turn">
                  <summary>What the last order brought ({last.digest.elapsedText.toLowerCase()})</summary>
                  <RollsTable rolls={last.rolls} />
                  <DigestLines digest={last.digest} />
                </details>
              )}
              <SituationPanel turnId={turn.id} situation={turn.situation} disabled={busy || showReadBack}
                              onPick={(k) => { setText((t) => appendKey(t, k)); orderRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }} />
              <div className="order-area" ref={orderRef}>
                {showReadBack && draft ? (
                  <ReadBackCard readBack={draft.readBack} revision={draft.revision} busy={busy}
                                onCommit={() => void commit()}
                                onChange={() => { setText(draft.rawText); setChanging(true); }}
                                onCancel={() => void cancelDraft()} />
                ) : (
                  <>
                    <OrderBox text={text} onText={setText} busy={busy} pending={pending} changing={changing}
                              onAsk={() => void ask(text, "auto")} onLookUp={() => void ask(text, "research")} onOrder={() => void giveOrders()} />
                    {changing && draft && (
                      <p className="quiet">
                        The earlier read-back is set aside until he gives the order again.{" "}
                        <button type="button" className="btn link" disabled={busy} onClick={() => { setChanging(false); setText(""); }}>Go back to it</button>{" "}
                        <button type="button" className="btn link" disabled={busy} onClick={() => { setText(""); void cancelDraft(); }}>Cancel the order</button>
                      </p>
                    )}
                  </>
                )}
                {actionError && <p className="error" role="alert">{actionError}</p>}
                <AskThread entries={turn.qa} busy={busy} onReveal={(q) => void ask(q, "reveal")} onOpenNote={openNote} looking={looking} />
              </div>
            </>
          )}
        </div>
      </main>

      {drawer === "reports" && <Drawer title="Reports" onClose={() => setDrawer(null)}><Reports beliefs={view.beliefs} /></Drawer>}
      {drawer === "letters" && <Drawer title="Letters" onClose={() => setDrawer(null)}><Letters letters={view.letters} /></Drawer>}
      {drawer === "people" && <Drawer title="People" onClose={() => setDrawer(null)}><People people={view.people} /></Drawer>}
      {drawer === "journal" && <Drawer title="Journal" wide onClose={() => setDrawer(null)}><Journal api={api} /></Drawer>}
      {drawer === "chronicle" && <Drawer title="Chronicle" wide onClose={() => setDrawer(null)}><Chronicle api={api} /></Drawer>}
      {drawer === "notes" && <Drawer title="Notes" wide onClose={() => setDrawer(null)}><Notes api={api} /></Drawer>}
      {drawer === "settings" && (
        <Drawer title="Settings" wide onClose={() => setDrawer(null)}>
          <SettingsPanel api={api} initial={state.settings} onSaved={(s: SettingsPublic) => setState((st) => (st ? { ...st, settings: s } : st))} />
        </Drawer>
      )}
    </div>
  );
}
