import type { PlayerDigest, PublicRolls } from "@desk/contracts";
import { Markdown } from "./Markdown.tsx";
import { DigestLines, RollsTable } from "./Rolls.tsx";

export type ResolvingState = {
  stage: string;
  rolls?: PublicRolls;
  digest?: PlayerDigest;
  scene: string;
  error?: { stage: string; message: string; retryable: boolean };
};

export function Resolving({ r, order, onRetry, retrying }: { r: ResolvingState; order?: string; onRetry: () => void; retrying: boolean }) {
  return (
    <section className="resolving" aria-live="polite">
      {order && <p className="order-given"><b>Ordered:</b> {order}</p>}
      {!r.error && <p className="stage"><span className="pulse" aria-hidden="true" />{r.stage}…</p>}
      {r.rolls && (
        <>
          <h3>The dice</h3>
          <RollsTable rolls={r.rolls} />
        </>
      )}
      {r.digest && (
        <>
          <h3>What Charles sees of it</h3>
          <DigestLines digest={r.digest} />
        </>
      )}
      {r.scene && <Markdown text={r.scene} className="scene streaming" />}
      {r.error && (
        <div className="error" role="alert">
          <p><b>The turn has stopped.</b> {r.error.message}</p>
          {r.error.retryable
            ? <button type="button" className="btn primary" disabled={retrying} onClick={onRetry}>{retrying ? "Trying again…" : "Retry"}</button>
            : <p className="quiet">This cannot be retried from here. Check Settings, then reload the page.</p>}
          {r.rolls && <p className="quiet">Dice already thrown are kept. They are never thrown twice.</p>}
        </div>
      )}
    </section>
  );
}
