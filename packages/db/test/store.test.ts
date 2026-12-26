import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Settings, World } from "@desk/contracts";
import type { Situation, Turn } from "@desk/contracts";
import { BACKUPS_KEPT, openStore } from "../src/index.ts";

function makeWorld(): World {
  return World.parse({
    campaignId: "test", campaignName: "Test campaign", now: "1811-03-27T15:00", sunset: "18:30", sunrise: "06:00",
    player: { personId: "hero", placeId: "wood" },
    map: { title: "Test", caveat: "Sketch, not to scale", rivers: [] },
    places: [{ id: "wood", name: "Oak Wood", x: 40, y: 50, kind: "wood" }],
    routes: [],
    units: [{ id: "bde", name: "Light Brigade", side: "allied", playerCommand: true, placeId: "wood", posture: "hidden", composition: [{ arm: "horse", men: 500 }] }],
    people: [{ id: "hero", name: "Charles Test", role: "Brigadier", side: "allied", placeId: "wood" }],
    facts: [], beliefs: [], letters: [],
    intent: { from: "Lord Chief", givenAt: "1811-03-26T20:00", headline: "Stay unseen.", points: [] },
    background: "A test.",
  });
}
const situation = (headline: string): Situation => ({
  headline, recap: "r", scene: "s", knows: [], suspects: [], unknown: [],
  options: ["A", "B", "C"].map((key) => ({ key: key as "A", title: "t", plan: "p", gain: "g", risk: "r" })),
});
const settings: Settings = Settings.parse({
  roles: Object.fromEntries(["interpreter", "referee", "narrator", "ask", "reveal"].map((r) => [r, { provider: "fake", model: "fake" }])),
  budget: { perTurnUsd: 1, perMonthUsd: 20 },
});

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "desk-db-"));
  file = join(dir, "campaign.sqlite");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Takes a turn from "situation" to a committed resolution, the way the server will. */
function rollTurn(store: ReturnType<typeof openStore>, minutes = 60) {
  const w = store.world();
  const turn: Turn = { ...store.currentTurn(), state: "rolled", seed: 7, rolls: [] };
  const next = { ...w, now: `1811-03-27T${String(15 + turn.seq).padStart(2, "0")}:00` };
  store.commitResolution({ expectedVersion: w.version, world: next, turn, events: [{ type: "clock_advanced", payload: { minutes } }, { type: "note", payload: undefined }] });
  return turn;
}

describe("store", () => {
  it("init is idempotent", () => {
    const s = openStore(file);
    expect(() => s.world()).toThrow(/not been started/);
    s.init(makeWorld(), situation("Opening"));
    const other = { ...makeWorld(), campaignName: "Another" };
    s.init(other, situation("Second opening"));
    expect(s.world().campaignName).toBe("Test campaign");
    expect(s.turns()).toHaveLength(1);
    expect(s.currentTurn()).toMatchObject({ id: "turn-1", seq: 1, state: "situation", startedAt: "1811-03-27T15:00", situation: { headline: "Opening" }, qa: [] });
    s.close();
    // Still a no-op from a fresh connection.
    const again = openStore(file);
    again.init(other, situation("Third opening"));
    expect(again.world().campaignName).toBe("Test campaign");
    expect(again.turns()).toHaveLength(1);
    again.close();
  });

  it("returns the same world and turn after close and reopen, at every stage of a turn", () => {
    let s = openStore(file);
    s.init(makeWorld(), situation("Opening"));
    const reopen = () => {
      const world = JSON.stringify(s.world());
      const turn = JSON.stringify(s.currentTurn());
      const turns = JSON.stringify(s.turns());
      s.close();
      s = openStore(file);
      expect(JSON.stringify(s.world())).toBe(world);
      expect(JSON.stringify(s.currentTurn())).toBe(turn);
      expect(JSON.stringify(s.turns())).toBe(turns);
    };
    reopen();

    // Mid-turn: a draft and a question are saved, then the process dies.
    const readBack = { restated: "Hold.", tasks: [], characterLocation: "Oak Wood", assumptions: [] };
    s.saveTurn({ ...s.currentTurn(), state: "drafted", draft: { rawText: "hold", revision: 1, readBack }, qa: [{ id: "q1", at: "2026-12-26T00:00:00Z", question: "Where is the enemy?", mode: "charles", answer: "East of the river.", suggestOutside: false }] });
    reopen();
    expect(s.currentTurn()).toMatchObject({ state: "drafted", draft: { revision: 1 }, qa: [{ id: "q1" }] });
    s.saveTurn({ ...s.currentTurn(), state: "committed", order: { revision: 1, rawText: "hold", readBack, confirmedAt: "1811-03-27T15:00" } });
    reopen();
    expect(s.currentTurn().state).toBe("committed");
    expect(s.world().version).toBe(0);

    rollTurn(s);
    reopen();
    expect(s.world()).toMatchObject({ version: 1, now: "1811-03-27T16:00" });
    expect(s.currentTurn()).toMatchObject({ seq: 1, state: "rolled", seed: 7 });

    const next = s.openNextTurn({ finished: s.currentTurn(), situation: situation("Second") });
    expect(next).toMatchObject({ id: "turn-2", seq: 2, state: "situation", startedAt: "1811-03-27T16:00" });
    reopen();
    expect(s.turns().map((t) => [t.seq, t.state])).toEqual([[1, "narrated"], [2, "situation"]]);
    expect(s.currentTurn().situation.headline).toBe("Second");
    // The same finished turn cannot open a second next turn.
    expect(() => s.openNextTurn({ finished: s.turns()[0]!, situation: situation("Again") })).toThrow(/already open/);
    expect(s.turns()).toHaveLength(2);
    s.close();
  });

  it("rejects a stale version and saves nothing", () => {
    const s = openStore(file);
    s.init(makeWorld(), situation("Opening"));
    const w = s.world();
    const turn: Turn = { ...s.currentTurn(), state: "rolled", seed: 1, rolls: [] };
    expect(() => s.commitResolution({ expectedVersion: 3, world: { ...w, now: "1811-03-27T18:00" }, turn, events: [{ type: "x", payload: 1 }] })).toThrow(/Stale world/);
    expect(s.world()).toMatchObject({ version: 0, now: "1811-03-27T15:00" });
    expect(s.currentTurn().state).toBe("situation");

    s.commitResolution({ expectedVersion: 0, world: { ...w, now: "1811-03-27T16:00" }, turn, events: [{ type: "x", payload: 1 }] });
    expect(s.world().version).toBe(1);
    // A second writer still holding version 0 is refused, and so is a second roll of the same turn.
    expect(() => s.commitResolution({ expectedVersion: 0, world: { ...w, now: "1811-03-27T19:00" }, turn, events: [] })).toThrow(/Stale world/);
    expect(() => s.commitResolution({ expectedVersion: 1, world: { ...w, now: "1811-03-27T19:00" }, turn, events: [] })).toThrow(/already been rolled/);
    expect(s.world()).toMatchObject({ version: 1, now: "1811-03-27T16:00" });
    s.close();

    const raw = new Database(file, { readonly: true });
    expect(raw.prepare("SELECT version FROM world_snapshot ORDER BY version").all()).toEqual([{ version: 0 }, { version: 1 }]);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 1 });
    raw.close();
  });

  it("rolls the whole commit back if any part fails", () => {
    const s = openStore(file);
    s.init(makeWorld(), situation("Opening"));
    const w = s.world();
    const bad = { ...s.currentTurn(), state: "rolled", seq: 99 } as Turn;
    expect(() => s.commitResolution({ expectedVersion: 0, world: w, turn: bad, events: [{ type: "x", payload: 1 }] })).toThrow();
    const notRolled = { ...s.currentTurn(), state: "planned" } as Turn;
    expect(() => s.commitResolution({ expectedVersion: 0, world: w, turn: notRolled, events: [] })).toThrow(/rolled/);
    const brokenWorld = { ...w, now: "not a time" } as World;
    expect(() => s.commitResolution({ expectedVersion: 0, world: brokenWorld, turn: { ...s.currentTurn(), state: "rolled" }, events: [{ type: "x", payload: 1 }] })).toThrow();
    expect(s.world().version).toBe(0);
    expect(s.currentTurn().state).toBe("situation");
    s.close();
    const raw = new Database(file, { readonly: true });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 0 });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM world_snapshot").get()).toEqual({ n: 1 });
    raw.close();
  });

  it("events cannot be updated or deleted", () => {
    const s = openStore(file);
    s.init(makeWorld(), situation("Opening"));
    rollTurn(s);
    s.close();
    const raw = new Database(file);
    const rows = () => raw.prepare("SELECT turn_seq, world_version, type, payload FROM event ORDER BY id").all();
    const before = rows();
    expect(before).toEqual([
      { turn_seq: 1, world_version: 1, type: "clock_advanced", payload: '{"minutes":60}' },
      { turn_seq: 1, world_version: 1, type: "note", payload: "null" },
    ]);
    expect(() => raw.prepare("UPDATE event SET type = 'forged'").run()).toThrow(/append-only/);
    expect(() => raw.prepare("DELETE FROM event").run()).toThrow(/append-only/);
    expect(() => raw.prepare("DELETE FROM event WHERE id = 1").run()).toThrow(/append-only/);
    expect(rows()).toEqual(before);
    raw.close();
  });

  it("validates what it reads", () => {
    const s = openStore(file);
    s.init(makeWorld(), situation("Opening"));
    s.close();
    const raw = new Database(file);
    raw.prepare("UPDATE turn SET json = ?").run(JSON.stringify({ id: "turn-1", seq: 1, state: "nonsense" }));
    raw.close();
    const again = openStore(file);
    expect(() => again.currentTurn()).toThrow();
    expect(again.world().campaignId).toBe("test");
    again.close();
  });

  it("keeps settings", () => {
    let s = openStore(file);
    expect(s.settings()).toBeUndefined();
    s.saveSettings(settings);
    s.saveSettings({ ...settings, budget: { perTurnUsd: 2, perMonthUsd: 30 } });
    s.close();
    s = openStore(file);
    expect(s.settings()).toEqual({ ...settings, budget: { perTurnUsd: 2, perMonthUsd: 30 } });
    expect(() => s.saveSettings({ budget: {} } as never)).toThrow();
    s.close();
  });

  it("sums usage by calendar month", () => {
    let clock = new Date("2026-11-30T23:59:00Z");
    let s = openStore(file, { now: () => clock });
    const model = { provider: "fake" as const, model: "m" };
    const use = (costUsd?: number) => s.recordUsage({ role: "referee", model, usage: { inputTokens: 100, outputTokens: 50, cachedInputTokens: 0, ...(costUsd !== undefined ? { costUsd } : {}) }, turnSeq: 1 });
    expect(s.spentThisMonthUsd()).toBe(0);
    use(0.25);
    use(0.5);
    expect(s.spentThisMonthUsd()).toBeCloseTo(0.75);
    clock = new Date("2026-12-01T00:01:00Z");
    expect(s.spentThisMonthUsd()).toBe(0);
    use(1.5);
    use(); // a model with no known price adds nothing
    use(0.125);
    expect(s.spentThisMonthUsd()).toBeCloseTo(1.625);
    s.close();
    s = openStore(file, { now: () => clock });
    expect(s.spentThisMonthUsd()).toBeCloseTo(1.625);
    clock = new Date("2026-11-15T12:00:00Z");
    expect(s.spentThisMonthUsd()).toBeCloseTo(0.75);
    clock = new Date("2027-12-15T12:00:00Z"); // same month name, another year
    expect(s.spentThisMonthUsd()).toBe(0);
    s.close();
  });

  it("backs up beside the file and keeps the latest thirty", async () => {
    let tick = Date.parse("2026-12-26T10:00:00Z");
    const s = openStore(file, { now: () => new Date((tick += 1000)) });
    s.init(makeWorld(), situation("Opening"));
    const first = s.backup("before turn 1 / test!");
    expect(first.startsWith(join(dir, "backups"))).toBe(true);
    expect(first).toMatch(/before-turn-1-test\.sqlite$/);
    await s.backupsSettled();
    expect(existsSync(first)).toBe(true);
    const copy = openStore(first);
    expect(copy.world().campaignName).toBe("Test campaign");
    expect(copy.currentTurn().seq).toBe(1);
    copy.close();

    rollTurn(s);
    const paths: string[] = [];
    for (let i = 0; i < BACKUPS_KEPT + 4; i++) paths.push(s.backup(`auto-${i}`));
    await s.backupsSettled();
    const kept = readdirSync(join(dir, "backups")).filter((f) => f.endsWith(".sqlite")).sort();
    expect(kept).toHaveLength(BACKUPS_KEPT);
    expect(existsSync(first)).toBe(false);
    expect(kept.map((f) => join(dir, "backups", f))).toEqual(paths.slice(-BACKUPS_KEPT));
    const latest = openStore(paths.at(-1)!);
    expect(latest.world().version).toBe(1);
    latest.close();

    // Closing while a backup is still being written lets it finish.
    const last = s.backup("at-close");
    s.close();
    await s.backupsSettled();
    const atClose = openStore(last);
    expect(atClose.world().version).toBe(1);
    atClose.close();
  });
});
