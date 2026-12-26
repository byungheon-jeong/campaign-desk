import type { PlayerDigest, PublicRolls } from "@desk/contracts";

export function sealedWords(n: number): string {
  if (n <= 0) return "No sealed rolls";
  return n === 1 ? "1 sealed roll" : `${n} sealed rolls`;
}

function factorWords(f: { label: string; mod: number }): string {
  return `${f.label} ${f.mod >= 0 ? "+" : "−"}${Math.abs(f.mod)}`;
}

export function RollsTable({ rolls }: { rolls: PublicRolls }) {
  return (
    <div className="rolls">
      {rolls.open.length > 0 && (
        <table className="rolls-table">
          <thead>
            <tr><th>Test</th><th className="num">Needed</th><th className="num">Rolled</th><th></th></tr>
          </thead>
          <tbody>
            {rolls.open.map((r) => (
              <tr key={r.checkId} className={r.pass ? "pass" : "fail"}>
                <td>
                  <div className="roll-name">{r.name}</div>
                  {r.factors.length > 0 && <div className="roll-factors">{r.factors.map(factorWords).join("; ")}</div>}
                  {r.line && <div className="roll-line">{r.line}</div>}
                </td>
                <td className="num">{r.odds} or less</td>
                <td className="num">{r.roll}</td>
                <td className="mark" aria-label={r.pass ? "Passed" : "Failed"} title={r.pass ? "Passed" : "Failed"}>{r.pass ? "✓" : "✗"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rolls.sealedCount > 0 && (
        <p className="sealed" title="Tests Charles could not observe. Their names, odds and results stay hidden.">
          {sealedWords(rolls.sealedCount)}. Charles could not see how they fell.
        </p>
      )}
    </div>
  );
}

export function DigestLines({ digest }: { digest: PlayerDigest }) {
  return (
    <div className="digest">
      <p className="digest-elapsed">{digest.elapsedText} pass.</p>
      <ul>{digest.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {digest.stopsBecause && <p className="digest-stop">{digest.stopsBecause}</p>}
    </div>
  );
}
