import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { QAEntry } from "@desk/contracts";
import { buildAskCall } from "../src/player/ask.js";
import { buildInterpretCall } from "../src/player/interpret.js";
import { buildNarrateCall } from "../src/player/narrate.js";
import { buildMessages } from "../src/run.js";
import { buildRefereeCall } from "../src/truth/referee.js";
import { buildRevealCall } from "../src/truth/reveal.js";
import { digest, HIDDEN_A, HIDDEN_B, makeWorld, order, situation, view } from "./fixtures.js";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const playerDir = join(src, "player");

/** Every prompt the three player-side roles would send, in both structured modes. */
function playerPrompts(history: QAEntry[] = []): string {
  const calls = [
    buildInterpretCall({ view, situation, orderText: "B first, then E" }),
    buildNarrateCall({ view, previous: situation, order, digest }),
    buildAskCall({ view, situation, question: "What does Reynier intend?", history }),
  ];
  return JSON.stringify(calls.flatMap((c) => [buildMessages(c, "schema"), buildMessages(c, "json")]));
}

describe("non-interference", () => {
  const worldA = makeWorld(HIDDEN_A);
  const worldB = makeWorld(HIDDEN_B);

  it("two worlds that differ only in hidden fields give the referee different prompts", () => {
    const a = JSON.stringify(buildMessages(buildRefereeCall({ world: worldA, situation, order, recent: [] }), "json"));
    const b = JSON.stringify(buildMessages(buildRefereeCall({ world: worldB, situation, order, recent: [] }), "json"));
    expect(a).not.toBe(b);
    for (const secret of Object.values(HIDDEN_A)) expect(a).toContain(secret);
    for (const secret of Object.values(HIDDEN_B)) expect(b).toContain(secret);
    expect(JSON.stringify(buildRevealCall({ world: worldA, situation, question: "?" }))).toContain(HIDDEN_A.intent);
    // The place Charles has not heard of is in the truth, flagged.
    expect(a).toContain("A hidden camp");
  });

  it("the interpreter, narrator and ask prompts are the same whichever world lies behind the view", () => {
    // The builders take the view and nothing else, so there is no way to hand them a world:
    // the same view gives the same bytes. Built twice, with each world in scope, to show it.
    void worldA;
    const first = playerPrompts();
    void worldB;
    const second = playerPrompts();
    expect(second).toBe(first);
    for (const secret of [...Object.values(HIDDEN_A), ...Object.values(HIDDEN_B), "A hidden camp", "secretcamp"]) expect(first).not.toContain(secret);
    // And they do carry what Charles knows.
    expect(first).toContain("Reynier is at Sabugal with about 9,500.");
    expect(first).toContain("probable; saw; source: scouts on the ridge; 3 h old");
    expect(first).toContain("430 rifles, 640 horse, 40 gunners, 4 guns");
    expect(first).toContain("foot yes, horse yes, guns no");
  });

  it("answers given behind the curtain are not fed back to the ask role", () => {
    const history: QAEntry[] = [
      { id: "1", at: "2026-12-26T00:00:00Z", question: "How far is the ford?", mode: "charles", answer: "Two miles.", suggestOutside: false, sources: [], spoiler: false },
      { id: "2", at: "2026-12-26T00:01:00Z", question: "What does Reynier intend?", mode: "reveal", answer: HIDDEN_A.intent, suggestOutside: false, sources: [], spoiler: false },
    ];
    const text = playerPrompts(history);
    expect(text).toContain("Two miles.");
    expect(text).not.toContain(HIDDEN_A.intent);
  });

  it("prompts are stable from call to call, so the cached prefix holds", () => {
    expect(playerPrompts()).toBe(playerPrompts());
    const a = buildAskCall({ view, situation, question: "One?", history: [] });
    const b = buildAskCall({ view, situation, question: "Two?", history: [] });
    expect(a.system).toBe(b.system);
    expect(a.context).toBe(b.context);
    expect(a.task).not.toBe(b.task);
  });
});

describe("the barrier in the source", () => {
  const importsOf = (file: string) => [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s+["']([^"']+)["']/g)].map((m) => m[1]!);

  /** Every local file reachable from the given one. */
  function reach(file: string, seen = new Set<string>()): Set<string> {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const spec of importsOf(file)) if (spec.startsWith(".")) reach(resolve(dirname(file), spec.replace(/\.js$/, ".ts")), seen);
    return seen;
  }

  const playerFiles = readdirSync(playerDir).map((f) => join(playerDir, f));

  it("covers the three player-side roles", () => {
    expect(playerFiles.map((f) => f.slice(playerDir.length + 1)).sort()).toEqual(["ask.ts", "interpret.ts", "memory-text.ts", "narrate.ts", "rules.ts", "view-text.ts"]);
  });

  it("no player-side file, nor anything it imports, names the World type or reaches the truth side", () => {
    for (const entry of playerFiles) {
      for (const file of reach(entry)) {
        const text = readFileSync(file, "utf8");
        expect(text, file).not.toMatch(/\bWorld\b/);
        expect(file, `${entry} reaches ${file}`).not.toContain(`${join(src, "truth")}`);
        for (const spec of importsOf(file)) {
          expect(spec, file).not.toMatch(/truth\/|world-text|referee|reveal|fake|game-master/);
          // Only the contracts, zod and local files: no way round through another package.
          expect(spec.startsWith(".") || spec === "@desk/contracts" || spec === "zod", `${file} imports ${spec}`).toBe(true);
        }
      }
    }
  });

  it("the truth side does name it, so the check above is a real one", () => {
    expect(readFileSync(join(src, "truth/referee.ts"), "utf8")).toMatch(/\bWorld\b/);
    expect(readFileSync(join(src, "truth/world-text.ts"), "utf8")).toMatch(/\bWorld\b/);
  });
});
