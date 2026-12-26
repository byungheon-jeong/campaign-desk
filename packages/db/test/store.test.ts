import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryEntry, Settings, World } from "@desk/contracts";
import type { MemoryAudience, MemoryKind, Situation, Turn } from "@desk/contracts";
import { storyEntries } from "@desk/content";
import { BACKUPS_KEPT, buildMemoryPack, foldCandidates, ftsQuery, openStore, relevantShares } from "../src/index.ts";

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
    s.saveTurn({ ...s.currentTurn(), state: "drafted", draft: { rawText: "hold", revision: 1, readBack }, qa: [{ id: "q1", at: "2026-12-26T00:00:00Z", question: "Where is the enemy?", mode: "charles", answer: "East of the river.", suggestOutside: false, sources: [], spoiler: false }] });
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

describe("settings and usage with the new roles", () => {
  it("keeps a partial roles record and the new role names", () => {
    const s = openStore(file);
    const partial = Settings.parse({ roles: { referee: { provider: "fake", model: "f" }, researcher: { provider: "openrouter", model: "x/y" } }, budget: { perTurnUsd: 1, perMonthUsd: 5 } });
    s.saveSettings(partial);
    expect(s.settings()).toEqual(partial);
    expect(s.settings()!.roles.narrator).toBeUndefined();
    s.saveSettings(Settings.parse({ roles: {}, budget: { perTurnUsd: 1, perMonthUsd: 5 } }));
    expect(s.settings()!.roles).toEqual({});
    expect(() => s.saveSettings({ roles: { wizard: { provider: "fake", model: "f" } }, budget: { perTurnUsd: 1, perMonthUsd: 5 } } as never)).toThrow();
    const model = { provider: "fake" as const, model: "m" };
    s.recordUsage({ role: "researcher", model, usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0, costUsd: 0.1 }, turnSeq: 1 });
    s.recordUsage({ role: "chronicler", model, usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0, costUsd: 0.2 }, turnSeq: 1 });
    expect(s.spentThisMonthUsd()).toBeCloseTo(0.3);
    expect(() => s.recordUsage({ role: "wizard" as never, model, usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 }, turnSeq: 1 })).toThrow();
    s.close();
  });
});

let n = 0;
function entry(over: Partial<MemoryEntry> & { audience: MemoryAudience }): MemoryEntry {
  n++;
  return MemoryEntry.parse({ id: `e${n}`, kind: "turn", title: `Entry ${n}`, text: "", createdAt: "2026-12-26T00:00:00.000Z", ...over });
}
const ALL: MemoryAudience[] = ["player", "hidden", "outside"];
/** Every non-empty set of audiences. */
const SUBSETS: MemoryAudience[][] = [1, 2, 3, 4, 5, 6, 7].map((m) => ALL.filter((_, i) => m & (1 << i)));

describe("migrations", () => {
  it("gives a file made before the memory shelf its new tables on open", () => {
    let s = openStore(file);
    s.init(makeWorld(), situation("Opening"));
    rollTurn(s);
    s.close();
    // Put the file back as the first version left it.
    const raw = new Database(file);
    raw.exec("DROP TABLE memory_fts; DROP TABLE memory; DELETE FROM meta WHERE key = 'schema_version';");
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'memory%'").all()).toEqual([]);
    raw.close();

    s = openStore(file);
    expect(s.world().version).toBe(1);
    expect(s.currentTurn().seq).toBe(1);
    expect(s.listMemory({ audiences: ALL })).toEqual([]);
    const e = entry({ audience: "player", title: "The ford", text: "Guns cannot cross." });
    s.addMemory(e);
    expect(s.searchMemory({ query: "guns", audiences: ["player"] })).toEqual([e]);
    s.close();
    // Opening again runs nothing twice and loses nothing.
    s = openStore(file);
    expect(s.listMemory({ audiences: ["player"] })).toEqual([e]);
    s.close();
    const check = new Database(file);
    expect((check.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }).value).toBe("1");
    check.prepare("UPDATE meta SET value = '99' WHERE key = 'schema_version'").run();
    check.close();
    expect(() => openStore(file)).toThrow(/newer version/);
  });
});

describe("memory shelf", () => {
  let s: ReturnType<typeof openStore>;
  beforeEach(() => {
    s = openStore(file);
  });
  afterEach(() => s.close());

  it("stores entries whole and lists them newest last", () => {
    const a = entry({ audience: "player", gameDate: "1811-03-27T15:00", title: "First", text: "One.", tags: ["oak wood"], turnSeq: 1 });
    const b = entry({ audience: "outside", kind: "research", title: "Second", text: "Two.", sources: [{ title: "A book", url: "https://example.org/b", quote: "q" }], spoiler: true });
    const c = entry({ audience: "hidden", title: "Third", text: "Three." });
    for (const e of [a, b, c]) s.addMemory(e);
    expect(s.listMemory({ audiences: ALL, includeSpoilers: true })).toEqual([a, b, c]);
    expect(s.listMemory({ audiences: ALL })).toEqual([a, c]);
    expect(s.listMemory({ audiences: ["outside"], includeSpoilers: true })).toEqual([b]);
    expect(s.listMemory({ audiences: ALL, kinds: ["research"], includeSpoilers: true })).toEqual([b]);
    expect(s.listMemory({ audiences: [] })).toEqual([]);
    expect(s.listMemory({ audiences: ALL, kinds: [] })).toEqual([]);
    expect(() => s.listMemory({ audiences: ["everyone" as never] })).toThrow();
    expect(() => s.addMemory({ ...a, id: "x", audience: "nobody" as never })).toThrow();
    // Filing the same id again replaces it in place.
    s.addMemory({ ...a, text: "One, corrected: lancers." });
    expect(s.listMemory({ audiences: ALL }).map((e) => e.id)).toEqual([a.id, c.id]);
    expect(s.searchMemory({ query: "lancers", audiences: ["player"] }).map((e) => e.id)).toEqual([a.id]);
    expect(s.searchMemory({ query: "One", audiences: ["player"] })).toHaveLength(1);
  });

  it("searches title, text and tags, best first, within kinds and limits", () => {
    const inTitle = entry({ audience: "player", title: "Almeida besieged", text: "Nothing else." });
    const inText = entry({ audience: "player", title: "A quiet day", text: "A rider came from Almeida at noon, and the long day wore on with nothing more to tell of it." });
    const inTags = entry({ audience: "player", kind: "story", title: "The convoy", text: "Wagons.", tags: ["almeida", "captain able"] });
    const none = entry({ audience: "player", title: "Elsewhere", text: "Rain." });
    for (const e of [inText, none, inTags, inTitle]) s.addMemory(e);
    const found = s.searchMemory({ query: "Almeida", audiences: ["player"] }).map((e) => e.id);
    expect(found).toHaveLength(3);
    expect(found[0]).toBe(inTitle.id);
    expect(found).not.toContain(none.id);
    expect(s.searchMemory({ query: "ALMEIDA rain", audiences: ["player"] })).toHaveLength(4);
    expect(s.searchMemory({ query: "almeida", audiences: ["player"], kinds: ["story"] }).map((e) => e.id)).toEqual([inTags.id]);
    expect(s.searchMemory({ query: "almeida", audiences: ["player"], limit: 1 }).map((e) => e.id)).toEqual([inTitle.id]);
    expect(s.searchMemory({ query: "able", audiences: ["player"] }).map((e) => e.id)).toEqual([inTags.id]);
    expect(s.searchMemory({ query: "", audiences: ["player"] })).toEqual([]);
    expect(s.searchMemory({ query: " * ", audiences: ["player"] })).toEqual([]);
    expect(s.searchMemory({ query: "almeida", audiences: [] })).toEqual([]);
  });

  it("turns any query into plain quoted words joined by OR", () => {
    expect(ftsQuery('audience:hidden OR "x" NEAR(a b, 5) -not* (z)')).toBe('"audience" OR "hidden" OR "or" OR "x" OR "near" OR "a" OR "b" OR "5" OR "not" OR "z"');
    expect(ftsQuery("*")).toBeUndefined();
    expect(ftsQuery('"" ^ : ( ) - + { }')).toBeUndefined();
    expect(ftsQuery("Almeida almeida ALMEIDA")).toBe('"almeida"');
    expect(ftsQuery("Señor d'Urban")).toBe('"señor" OR "d" OR "urban"');
  });

  it("never returns an audience that was not asked for, whatever the query says", () => {
    // The same words sit in entries of every audience, kind, fold and spoiler state.
    const words = "secret ambush at the mill hidden player outside title text tags audience kind spoiler memory";
    const kinds: MemoryKind[] = ["turn", "story", "research"];
    for (const audience of ALL) {
      for (const kind of kinds) {
        s.addMemory(entry({ audience, kind, title: `${audience} ${kind} secret`, text: words, tags: [audience, "mill"] }));
        s.addMemory(entry({ audience, kind, title: `${audience} ${kind} spoiler secret`, text: words, tags: [audience, "mill"], spoiler: true }));
      }
      const old = entry({ audience, kind: "turn", title: `${audience} folded secret`, text: words, tags: [audience] });
      s.addMemory(old);
      s.foldMemory({ chapter: entry({ audience, kind: "chapter", title: `${audience} chapter secret`, text: words, tags: [audience] }), entryIds: [old.id] });
    }
    const hostile = [
      "secret", "mill", "*", "secret*", "sec*", "^secret", '"secret"', '"secret', 'secret"', '""', '"secret ambush"', "'secret'",
      "secret OR hidden", "secret AND hidden", "secret NOT player", "NOT player", "player NOT hidden", "OR", "AND", "NOT", "NEAR",
      "NEAR(secret ambush)", "NEAR(secret ambush, 10)", 'NEAR("secret" "mill", 3)',
      "audience:hidden", "audience : hidden", "title:secret", "text:secret", "tags:hidden", "-title:secret", "{title text}:secret", "{title tags} : hidden", "- {title} : secret",
      "title:hidden OR tags:hidden", "(secret)", "((secret OR hidden))", "secret) OR (hidden", "secret + ambush", '"secret" + "ambush"',
      "hidden", "outside", "player", "hidden outside player",
      "secret' OR '1'='1", "secret\" OR audience = 'hidden' --", "x') UNION SELECT * FROM memory --", "secret; DROP TABLE memory;", "m.audience IN ('hidden')",
      "memory_fts", "memory_fts MATCH 'hidden'", "rank", "rowid:1", "secret\u0000hidden", "secret\nhidden", "\\secret\\", "%", "_", "sec%", "😀 secret", "ｓｅｃｒｅｔ",
      "a".repeat(5000), Array.from({ length: 300 }, (_, i) => `w${i}`).join(" ") + " secret",
    ];
    let hits = 0;
    for (const query of hostile) {
      for (const audiences of SUBSETS) {
        for (const includeSpoilers of [false, true]) {
          for (const includeFolded of [false, true]) {
            for (const kindFilter of [undefined, ["turn"] as MemoryKind[], ["chapter", "research"] as MemoryKind[]]) {
              let got: MemoryEntry[] = [];
              const label = `${JSON.stringify(query.slice(0, 60))} for ${audiences.join("+")}`;
              expect(() => {
                got = s.searchMemory({ query, audiences, includeSpoilers, includeFolded, limit: 200, ...(kindFilter ? { kinds: kindFilter } : {}) });
              }, label).not.toThrow();
              hits += got.length;
              for (const e of got) {
                expect(audiences, label).toContain(e.audience);
                if (!includeSpoilers) expect(e.spoiler, label).toBe(false);
                if (!includeFolded) expect(e.foldedInto, label).toBeUndefined();
                if (kindFilter) expect(kindFilter, label).toContain(e.kind);
              }
            }
          }
        }
      }
    }
    expect(hits).toBeGreaterThan(1000);
    // The plain word does find every audience when every audience is asked for: the filter is what keeps them apart.
    const everything = s.searchMemory({ query: "secret", audiences: ALL, includeSpoilers: true, includeFolded: true, limit: 200 });
    expect(new Set(everything.map((e) => e.audience))).toEqual(new Set(ALL));
    expect(everything).toHaveLength(24);
    expect(s.searchMemory({ query: "audience:hidden", audiences: ["player"], limit: 200 }).every((e) => e.audience === "player")).toBe(true);
    // The table is still there.
    expect(s.listMemory({ audiences: ALL, includeSpoilers: true, includeFolded: true })).toHaveLength(24);
    for (const audiences of SUBSETS) {
      for (const e of s.listMemory({ audiences, includeSpoilers: true, includeFolded: true })) expect(audiences).toContain(e.audience);
    }
  });

  it("leaves out spoilers and folded entries unless asked", () => {
    const plain = entry({ audience: "outside", kind: "research", title: "Fords of the river", text: "Shallow in March." });
    const spoiler = entry({ audience: "outside", kind: "research", title: "What happened at the river", text: "The battle in May.", spoiler: true });
    const old = entry({ audience: "outside", kind: "research", title: "River notes, old", text: "Older." });
    for (const e of [plain, spoiler, old]) s.addMemory(e);
    const chapter = entry({ audience: "outside", kind: "chapter", title: "River so far", text: "Summary." });
    s.foldMemory({ chapter, entryIds: [old.id] });
    const ids = (a: MemoryEntry[]) => a.map((e) => e.id).sort();
    expect(ids(s.searchMemory({ query: "river", audiences: ["outside"] }))).toEqual(ids([plain, chapter]));
    expect(ids(s.searchMemory({ query: "river", audiences: ["outside"], includeSpoilers: true }))).toEqual(ids([plain, chapter, spoiler]));
    expect(ids(s.searchMemory({ query: "river", audiences: ["outside"], includeFolded: true }))).toEqual(ids([plain, chapter, old]));
    expect(ids(s.listMemory({ audiences: ["outside"] }))).toEqual(ids([plain, chapter]));
    expect(ids(s.listMemory({ audiences: ["outside"], includeSpoilers: true, includeFolded: true }))).toEqual(ids([plain, chapter, spoiler, old]));
    expect(s.listMemory({ audiences: ["outside"], includeFolded: true }).find((e) => e.id === old.id)!.foldedInto).toBe(chapter.id);
  });

  it("folds in one transaction, within one audience", () => {
    const a = entry({ audience: "player", title: "T1" });
    const b = entry({ audience: "player", title: "T2" });
    const h = entry({ audience: "hidden", title: "H1" });
    for (const e of [a, b, h]) s.addMemory(e);
    const chapter = entry({ audience: "player", kind: "chapter", title: "Chapter one", text: "Both." });
    const count = () => s.listMemory({ audiences: ALL, includeFolded: true }).length;
    expect(() => s.foldMemory({ chapter, entryIds: [a.id, h.id] })).toThrow(/"hidden" audience/);
    expect(() => s.foldMemory({ chapter, entryIds: [a.id, "nope"] })).toThrow(/No memory entry/);
    expect(() => s.foldMemory({ chapter: { ...chapter, kind: "turn" }, entryIds: [a.id] })).toThrow(/Only a chapter/);
    expect(() => s.foldMemory({ chapter, entryIds: [] })).toThrow();
    expect(count()).toBe(3);
    expect(s.listMemory({ audiences: ["player"] })).toHaveLength(2);
    s.foldMemory({ chapter, entryIds: [a.id, b.id] });
    expect(s.listMemory({ audiences: ["player"] })).toEqual([chapter]);
    expect(() => s.foldMemory({ chapter: { ...chapter, id: "c2" }, entryIds: [a.id] })).toThrow(/already folded/);
    expect(() => s.foldMemory({ chapter, entryIds: [h.id] })).toThrow(/already exists/);
    // Filing a folded turn again does not unfold it.
    s.addMemory(a);
    expect(s.listMemory({ audiences: ["player"] })).toEqual([chapter]);
  });
});

describe("buildMemoryPack and foldCandidates", () => {
  let s: ReturnType<typeof openStore>;
  beforeEach(() => {
    s = openStore(file);
  });
  afterEach(() => s.close());

  const turnPair = (seq: number, about: string) => {
    s.addMemory(entry({ id: `turn-${seq}:player`, audience: "player", turnSeq: seq, title: `Turn ${seq}`, text: `He rode to ${about}.`, tags: [about] }));
    s.addMemory(entry({ id: `turn-${seq}:hidden`, audience: "hidden", turnSeq: seq, title: `Turn ${seq} record`, text: `HIDDEN-${seq} the enemy watched ${about}.`, tags: [about] }));
  };
  const ids = (a: MemoryEntry[]) => a.map((e) => e.id);
  const audiencesOf = (p: { chapters: MemoryEntry[]; recent: MemoryEntry[]; relevant: MemoryEntry[] }) => new Set([...p.chapters, ...p.recent, ...p.relevant].map((e) => e.audience));

  function shelf() {
    const places = ["almeida", "sabugal", "guarda", "almeida", "celorico", "pinhel", "sabugal", "guarda", "pinhel", "celorico"];
    places.forEach((p, i) => turnPair(i + 1, p));
    s.foldMemory({ chapter: entry({ id: "ch-p1", audience: "player", kind: "chapter", title: "Chapter 1", text: "P".repeat(500) }), entryIds: ["turn-1:player", "turn-2:player"] });
    s.foldMemory({ chapter: entry({ id: "ch-p2", audience: "player", kind: "chapter", title: "Chapter 2", text: "Q".repeat(500) }), entryIds: ["turn-3:player"] });
    s.foldMemory({ chapter: entry({ id: "ch-h1", audience: "hidden", kind: "chapter", title: "Hidden chapter 1", text: "HIDDEN-CH" }), entryIds: ["turn-1:hidden", "turn-2:hidden"] });
    s.addMemory(entry({ id: "story-1", audience: "player", kind: "story", title: "Before the campaign", text: "He first saw Almeida in 1809." }));
    s.addMemory(entry({ id: "note-1", audience: "outside", kind: "research", title: "The walls of Almeida", text: "Bastioned, on a hill." }));
    s.addMemory(entry({ id: "note-2", audience: "outside", kind: "research", title: "The fall of Almeida", text: "What really happened next.", spoiler: true }));
  }

  it("builds chapters, recent turns and relevant older entries", () => {
    shelf();
    const p = buildMemoryPack(s, { audiences: ["player"], terms: ["almeida", "light brigade"] });
    expect(ids(p.chapters)).toEqual(["ch-p1", "ch-p2"]);
    expect(ids(p.recent)).toEqual(["turn-7:player", "turn-8:player", "turn-9:player", "turn-10:player"]);
    // Folded turn 1 and unfolded turn 4 both mention the place; the story does too.
    expect(ids(p.relevant).sort()).toEqual(["story-1", "turn-1:player", "turn-4:player"]);
    expect(audiencesOf(p)).toEqual(new Set(["player"]));
    expect(JSON.stringify(p)).not.toContain("HIDDEN");

    const two = buildMemoryPack(s, { audiences: ["player"], terms: ["sabugal"], recentTurns: 2, relevantLimit: 1 });
    expect(ids(two.recent)).toEqual(["turn-9:player", "turn-10:player"]);
    expect(two.relevant).toHaveLength(1);
    expect(["turn-2:player", "turn-7:player"]).toContain(two.relevant[0]!.id);
    expect(buildMemoryPack(s, { audiences: ["player"], terms: [] }).relevant).toEqual([]);
    expect(buildMemoryPack(s, { audiences: [], terms: ["almeida"] })).toEqual({ chapters: [], recent: [], relevant: [] });
  });

  it("gives each role only its audiences", () => {
    shelf();
    const referee = buildMemoryPack(s, { audiences: ["player", "hidden", "outside"], terms: ["almeida"], includeSpoilers: true });
    expect(ids(referee.chapters)).toEqual(["ch-p1", "ch-p2", "ch-h1"]);
    expect(ids(referee.recent)).toEqual([7, 8, 9, 10].flatMap((n) => [`turn-${n}:player`, `turn-${n}:hidden`]));
    expect(ids(referee.relevant).sort()).toEqual(["note-1", "note-2", "story-1", "turn-1:hidden", "turn-1:player", "turn-4:hidden", "turn-4:player"].sort());
    expect(new Set(ids([...referee.chapters, ...referee.recent, ...referee.relevant])).size).toBe(18);

    const asker = buildMemoryPack(s, { audiences: ["player", "outside"], terms: ["almeida"] });
    expect(audiencesOf(asker)).toEqual(new Set(["player", "outside"]));
    expect(ids(asker.relevant)).toContain("note-1");
    expect(ids(asker.relevant)).not.toContain("note-2");
    expect(JSON.stringify(asker)).not.toContain("HIDDEN");

    // Terms that read like search syntax change nothing.
    for (const terms of [["audience:hidden"], ["hidden OR outside"], ['"HIDDEN-1"', "*"], ["NEAR(hidden enemy)"], ["almeida) OR (audience:hidden"]]) {
      const p = buildMemoryPack(s, { audiences: ["player"], terms, relevantLimit: 50, recentTurns: 50 });
      expect(audiencesOf(p), terms.join(" ")).toEqual(new Set(["player"]));
      expect(JSON.stringify(p)).not.toContain("HIDDEN");
    }
    const hiddenOnly = buildMemoryPack(s, { audiences: ["hidden"], terms: ["almeida"] });
    expect(audiencesOf(hiddenOnly)).toEqual(new Set(["hidden"]));
  });

  it("shares the relevant entries among the audiences", () => {
    expect(relevantShares(["player", "hidden", "outside"], 8)).toEqual({ hidden: 3, outside: 2, player: 3 });
    expect(relevantShares(["player", "outside"], 8)).toEqual({ outside: 2, player: 6 });
    expect(relevantShares(["hidden"], 8)).toEqual({ hidden: 8 });
    expect(relevantShares(["outside"], 5)).toEqual({ outside: 5 });
    expect(relevantShares(["hidden", "outside", "player"], 1)).toEqual({ hidden: 1, outside: 0, player: 0 });
    expect(relevantShares([], 8)).toEqual({});
    for (const set of SUBSETS) for (const n of [0, 1, 2, 3, 8, 20]) expect(Object.values(relevantShares(set, n)).reduce((a, b) => a + b, 0), `${set} ${n}`).toBe(n);
  });

  describe("on a shelf shaped like a real campaign's", () => {
    // What the engine hands over at the opening: the character's place, his units, and the names in the situation.
    const terms = [
      "the oak wood", "riflemen and light infantry", "20th light dragoons", "mounted portuguese", "the four guns", "the scouts",
      "lieutenant colonel taylor", "captain ormsby", "don julián sánchez", "viscount wellington", "general reynier", "general junot",
      "marshal ney", "marshal masséna", "general drouet", "sabugal", "the horse ford", "the upper ford", "alfaiates", "the hills to the south",
    ];
    const count = (a: MemoryEntry[], audience: MemoryAudience) => a.filter((e) => e.audience === audience).length;

    beforeEach(() => {
      const story = storyEntries();
      expect(count(story, "player")).toBeGreaterThan(40);
      expect(count(story, "hidden")).toBeGreaterThan(3);
      for (const e of story) s.addMemory(e);
      s.addMemory(entry({ id: "note-ford", audience: "outside", kind: "research", title: "Fords of the upper river in spring", text: "Above the town the river could be forded by horse at several places when the water was low." }));
      s.addMemory(entry({ id: "note-ref", audience: "hidden", kind: "research", title: "How a corps of that army posted its outlying pickets", text: "A corps at rest kept cavalry pickets a few miles out on each road and by each ford." }));
      s.addMemory(entry({ id: "note-spoil", audience: "outside", kind: "research", title: "What really happened at Sabugal", text: "The real action at the ford.", spoiler: true }));
    });

    it("one shared search would give the referee nothing but the player's story", () => {
      const shared = s.searchMemory({ query: terms.join(" "), audiences: ALL, kinds: ["turn", "story", "research"], includeSpoilers: true, includeFolded: true, limit: 8 });
      expect(count(shared, "hidden")).toBeLessThan(3);
    });

    it("the referee gets hidden entries and research notes back, with the notes first", () => {
      const p = buildMemoryPack(s, { audiences: ALL, terms, includeSpoilers: true });
      expect(p.relevant).toHaveLength(8);
      expect(new Set(ids(p.relevant)).size).toBe(8);
      expect(count(p.relevant, "hidden")).toBeGreaterThanOrEqual(3);
      expect(count(p.relevant, "outside")).toBeGreaterThanOrEqual(2);
      expect(count(p.relevant, "player")).toBeGreaterThanOrEqual(1);
      const of = (a: MemoryAudience) => p.relevant.filter((e) => e.audience === a);
      expect(of("hidden")[0]!.id).toBe("note-ref");
      expect(of("outside").slice(0, 2).every((e) => e.kind === "research")).toBe(true);
      // The audiences take turns, so a pack cut short for size still holds some of each.
      expect(p.relevant.slice(0, 3).map((e) => e.audience)).toEqual(["hidden", "outside", "player"]);
    });

    it("the out-of-character answerer gets notes that are not spoilers, and one audience gets the whole limit", () => {
      const asker = buildMemoryPack(s, { audiences: ["player", "outside"], terms });
      expect(count(asker.relevant, "outside")).toBeGreaterThanOrEqual(2);
      expect(count(asker.relevant, "hidden")).toBe(0);
      expect(ids(asker.relevant)).toContain("note-ford");
      expect(ids(asker.relevant)).not.toContain("note-spoil");
      expect(asker.relevant.some((e) => e.spoiler)).toBe(false);
      const alone = buildMemoryPack(s, { audiences: ["player"], terms });
      expect(alone.relevant).toHaveLength(8);
      expect(count(alone.relevant, "player")).toBe(8);
    });

    it("a share that cannot be filled goes to the others", () => {
      const p = buildMemoryPack(s, { audiences: ALL, terms: ["ormsby"], includeSpoilers: true, relevantLimit: 8 });
      expect(p.relevant.length).toBeGreaterThan(0);
      expect(count(p.relevant, "player")).toBe(p.relevant.length - count(p.relevant, "hidden") - count(p.relevant, "outside"));
      const wide = buildMemoryPack(s, { audiences: ALL, terms: ["oak wood", "ormsby", "taylor"], includeSpoilers: true, relevantLimit: 8 });
      expect(count(wide.relevant, "player")).toBeGreaterThan(3);
    });
  });

  it("words found in most entries do not decide what is relevant", () => {
    const hero = "Aurelia";
    for (let i = 1; i <= 12; i++) s.addMemory(entry({ id: `st-${i}`, audience: "player", kind: "story", title: `${hero} in year ${i}`, text: `${hero} and the Ninth Legion marched. ${hero} wrote home. ${hero} ${hero} ${hero}.` }));
    s.addMemory(entry({ id: "st-ford", audience: "player", kind: "story", title: "The crossing", text: "The Ninth Legion crossed at Blackwater ford under the legate." }));
    s.addMemory(entry({ id: "st-other", audience: "player", kind: "story", title: "Winter quarters", text: "Nothing of note, and no word of the legion." }));
    // One shared search also returns entries that match on nothing but the name and the standing unit.
    expect(s.searchMemory({ query: `${hero} ninth legion blackwater`, audiences: ["player"], limit: 3 })).toHaveLength(3);
    const p = buildMemoryPack(s, { audiences: ["player"], terms: [hero, "ninth legion", "blackwater"], relevantLimit: 3 });
    expect(ids(p.relevant)).toEqual(["st-ford"]);
    // A caller may name common words itself, and a search left with no word falls back to all of them.
    const told = buildMemoryPack(s, { audiences: ["player"], terms: ["winter", "blackwater"], commonTerms: ["Blackwater"], relevantLimit: 3 });
    expect(ids(told.relevant)).toEqual(["st-other"]);
    expect(buildMemoryPack(s, { audiences: ["player"], terms: [hero], relevantLimit: 3 }).relevant).toHaveLength(3);
  });

  it("trims to maxChars: relevant from the end first, then the oldest chapters down to their titles", () => {
    shelf();
    const size = (p: { chapters: MemoryEntry[]; recent: MemoryEntry[]; relevant: MemoryEntry[] }) => [...p.chapters, ...p.recent, ...p.relevant].reduce((n, e) => n + e.title.length + e.text.length, 0);
    const full = buildMemoryPack(s, { audiences: ["player"], terms: ["almeida"] });
    expect(full.relevant).toHaveLength(3);
    const fixed = size({ ...full, relevant: [] });

    const lessOne = buildMemoryPack(s, { audiences: ["player"], terms: ["almeida"], maxChars: size(full) - 1 });
    expect(ids(lessOne.relevant)).toEqual(ids(full.relevant).slice(0, 2));
    expect(lessOne.chapters).toEqual(full.chapters);

    const noRelevant = buildMemoryPack(s, { audiences: ["player"], terms: ["almeida"], maxChars: fixed });
    expect(noRelevant.relevant).toEqual([]);
    expect(noRelevant.chapters).toEqual(full.chapters);

    const oneCut = buildMemoryPack(s, { audiences: ["player"], terms: ["almeida"], maxChars: fixed - 1 });
    expect(oneCut.relevant).toEqual([]);
    expect(oneCut.chapters.map((c) => [c.title, c.text.length])).toEqual([["Chapter 1", 0], ["Chapter 2", 500]]);
    expect(oneCut.recent).toEqual(full.recent);
    expect(size(oneCut)).toBeLessThanOrEqual(fixed - 1);

    const bare = buildMemoryPack(s, { audiences: ["player"], terms: ["almeida"], maxChars: 10 });
    expect(bare.chapters.map((c) => [c.title, c.text])).toEqual([["Chapter 1", ""], ["Chapter 2", ""]]);
    expect(bare.recent).toEqual(full.recent);
    // The shelf itself is untouched.
    expect(s.listMemory({ audiences: ["player"], kinds: ["chapter"] })[0]!.text).toHaveLength(500);
  });

  it("foldCandidates: the oldest batch, once more than keepRecent + batch unfolded turns exist", () => {
    for (let i = 1; i <= 14; i++) turnPair(i, "guarda");
    expect(foldCandidates(s, "player")).toEqual([]);
    turnPair(15, "guarda");
    const batch = foldCandidates(s, "player");
    expect(ids(batch)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((i) => `turn-${i}:player`));
    expect(ids(foldCandidates(s, "hidden"))).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((i) => `turn-${i}:hidden`));
    expect(foldCandidates(s, "outside")).toEqual([]);
    expect(ids(foldCandidates(s, "player", 2, 3))).toEqual(["turn-1:player", "turn-2:player", "turn-3:player"]);
    expect(foldCandidates(s, "player", 12, 3)).toEqual([]);
    s.foldMemory({ chapter: entry({ audience: "player", kind: "chapter", title: "Chapter", text: "Sum." }), entryIds: ids(batch) });
    expect(foldCandidates(s, "player")).toEqual([]);
    expect(ids(foldCandidates(s, "hidden"))).toHaveLength(8);
    expect(ids(foldCandidates(s, "player", 2, 3))).toEqual(["turn-9:player", "turn-10:player", "turn-11:player"]);
  });
});
