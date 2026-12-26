/**
 * @desk/db. The campaign's memory: one SQLite file.
 * World snapshots are kept one per version; events are append-only; everything read back is
 * checked against the shared schemas.
 */
import Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { MemoryAudience, MemoryEntry, MemoryKind, RoleName, Settings, Turn, World } from "@desk/contracts";
import type { MemoryPack, ModelRef, Store, Usage } from "@desk/contracts";

export const BACKUPS_KEPT = 30;

export type StoreOptions = {
  /** Wall clock, for usage records and backup names. Replaceable in tests. */
  now?: () => Date;
};

/** The contract's Store, plus a way to wait for backups that are still being written. */
export type DeskStore = Store & {
  /** Resolves when every backup started so far has finished and old ones have been pruned. */
  backupsSettled(): Promise<void>;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS world_snapshot (
  version INTEGER PRIMARY KEY,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS turn (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  turn_seq INTEGER NOT NULL,
  world_version INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS event_no_update BEFORE UPDATE ON event
BEGIN SELECT RAISE(ABORT, 'events are append-only: they cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS event_no_delete BEFORE DELETE ON event
BEGIN SELECT RAISE(ABORT, 'events are append-only: they cannot be deleted'); END;
CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  month TEXT NOT NULL,
  turn_seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cached_input_tokens INTEGER NOT NULL,
  cost_usd REAL
);
CREATE INDEX IF NOT EXISTS usage_month ON usage (month);
CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL);
`;

/**
 * Changes to the file's layout after the first version, in order. Each runs once, in one
 * transaction, and the number of the last one applied is kept in `meta` under "schema_version".
 * A file made before a migration existed gains it the next time it is opened. Only ever add to
 * the end of this list.
 */
const MIGRATIONS: Array<{ id: number; sql: string }> = [
  {
    id: 1,
    sql: `
CREATE TABLE IF NOT EXISTS memory (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('turn','chapter','story','research')),
  audience TEXT NOT NULL CHECK (audience IN ('player','hidden','outside')),
  game_date TEXT,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  tags TEXT NOT NULL,
  sources TEXT NOT NULL,
  spoiler INTEGER NOT NULL DEFAULT 0,
  turn_seq INTEGER,
  folded_into TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memory_audience ON memory (audience, kind);
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(title, text, tags, tokenize = 'unicode61 remove_diacritics 2');
`,
  },
];

export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 200;
const SEARCH_MAX_TERMS = 48;

/**
 * Turns anything a user or a model typed into a safe full-text query: the words alone, each in
 * double quotes, joined by OR. Quotes, brackets, column filters, NEAR, AND, NOT, "-" and "*" all
 * lose their meaning, because only letters and digits survive and every word is a quoted string.
 * Returns undefined when no word is left.
 */
export function ftsQuery(raw: string): string | undefined {
  const words: string[] = [];
  for (const m of String(raw).toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
    if (!words.includes(m[0])) words.push(m[0]);
    if (words.length >= SEARCH_MAX_TERMS) break;
  }
  return words.length ? words.map((w) => `"${w}"`).join(" OR ") : undefined;
}

type MemoryRow = {
  seq: number; id: string; kind: string; audience: string; game_date: string | null; title: string; text: string;
  tags: string; sources: string; spoiler: number; turn_seq: number | null; folded_into: string | null; created_at: string;
};

const entryOf = (r: MemoryRow): MemoryEntry =>
  MemoryEntry.parse({
    id: r.id,
    kind: r.kind,
    audience: r.audience,
    ...(r.game_date !== null ? { gameDate: r.game_date } : {}),
    title: r.title,
    text: r.text,
    tags: JSON.parse(r.tags),
    sources: JSON.parse(r.sources),
    spoiler: r.spoiler === 1,
    ...(r.turn_seq !== null ? { turnSeq: r.turn_seq } : {}),
    ...(r.folded_into !== null ? { foldedInto: r.folded_into } : {}),
    createdAt: r.created_at,
  });

type MemoryFilter = { audiences: MemoryAudience[]; kinds?: MemoryKind[] | undefined; includeSpoilers?: boolean | undefined; includeFolded?: boolean | undefined };

/**
 * The WHERE clause shared by search and list. The audience test is always present and is built
 * only from values the schema accepts, bound as parameters; with no audience nothing is asked.
 */
function memoryWhere(f: MemoryFilter): { sql: string; params: string[]; audiences: Set<string> } | undefined {
  const audiences = [...new Set((f.audiences ?? []).map((a) => MemoryAudience.parse(a)))];
  if (audiences.length === 0) return undefined;
  const parts = [`m.audience IN (${audiences.map(() => "?").join(", ")})`];
  const params: string[] = [...audiences];
  if (f.kinds !== undefined) {
    const kinds = [...new Set(f.kinds.map((k) => MemoryKind.parse(k)))];
    if (kinds.length === 0) return undefined;
    parts.push(`m.kind IN (${kinds.map(() => "?").join(", ")})`);
    params.push(...kinds);
  }
  if (f.includeSpoilers !== true) parts.push("m.spoiler = 0");
  if (f.includeFolded !== true) parts.push("m.folded_into IS NULL");
  return { sql: parts.join(" AND "), params, audiences: new Set(audiences) };
}

export function openStore(filePath: string, options: StoreOptions = {}): DeskStore {
  const file = resolve(filePath);
  mkdirSync(dirname(file), { recursive: true });
  const now = options.now ?? (() => new Date());
  const stamp = () => now().toISOString();
  /** Calendar month in UTC: "2026-12". */
  const monthOf = (d: Date) => d.toISOString().slice(0, 7);

  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  db.transaction(() => {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
    let at = row ? Number(row.value) : 0;
    if (!Number.isInteger(at) || at < 0) throw new Error(`The campaign file's schema_version is "${row?.value}": the file is damaged.`);
    const newest = MIGRATIONS.at(-1)!.id;
    if (at > newest) throw new Error(`The campaign file was written by a newer version of the app (layout ${at}; this version knows ${newest}).`);
    for (const m of MIGRATIONS) {
      if (m.id <= at) continue;
      db.exec(m.sql);
      at = m.id;
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(at));
    }
  }).immediate();

  let closed = false;
  let backupCount = 0;
  const pending = new Set<Promise<void>>();

  const q = {
    meta: db.prepare("SELECT value FROM meta WHERE key = ?"),
    setMeta: db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"),
    latestWorld: db.prepare("SELECT version, json FROM world_snapshot ORDER BY version DESC LIMIT 1"),
    insertWorld: db.prepare("INSERT INTO world_snapshot (version, json, created_at) VALUES (?, ?, ?)"),
    latestTurn: db.prepare("SELECT seq, json FROM turn ORDER BY seq DESC LIMIT 1"),
    turnBySeq: db.prepare("SELECT seq, id, state, json FROM turn WHERE seq = ?"),
    allTurns: db.prepare("SELECT json FROM turn ORDER BY seq ASC"),
    insertTurn: db.prepare("INSERT INTO turn (seq, id, state, json, updated_at) VALUES (?, ?, ?, ?, ?)"),
    updateTurn: db.prepare("UPDATE turn SET state = ?, json = ?, updated_at = ? WHERE seq = ? AND id = ?"),
    insertEvent: db.prepare("INSERT INTO event (turn_seq, world_version, type, payload, created_at) VALUES (?, ?, ?, ?, ?)"),
    settings: db.prepare("SELECT json FROM settings WHERE id = 1"),
    saveSettings: db.prepare("INSERT INTO settings (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at"),
    insertUsage: db.prepare("INSERT INTO usage (at, month, turn_seq, role, provider, model, input_tokens, output_tokens, cached_input_tokens, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    spent: db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM usage WHERE month = ?"),
    memoryById: db.prepare("SELECT * FROM memory WHERE id = ?"),
    insertMemory: db.prepare("INSERT INTO memory (id, kind, audience, game_date, title, text, tags, sources, spoiler, turn_seq, folded_into, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    updateMemory: db.prepare("UPDATE memory SET kind = ?, audience = ?, game_date = ?, title = ?, text = ?, tags = ?, sources = ?, spoiler = ?, turn_seq = ?, folded_into = ?, created_at = ? WHERE seq = ?"),
    insertFts: db.prepare("INSERT INTO memory_fts (rowid, title, text, tags) VALUES (?, ?, ?, ?)"),
    deleteFts: db.prepare("DELETE FROM memory_fts WHERE rowid = ?"),
    foldOne: db.prepare("UPDATE memory SET folded_into = ? WHERE id = ?"),
  };

  const initialised = () => q.meta.get("initialised") !== undefined;
  const mustBeInitialised = () => {
    if (!initialised()) throw new Error("The campaign has not been started: call init first.");
  };

  const readWorld = (): World => {
    mustBeInitialised();
    const row = q.latestWorld.get() as { version: number; json: string };
    const world = World.parse(JSON.parse(row.json));
    if (world.version !== row.version) throw new Error(`World snapshot ${row.version} carries version ${world.version}: the file is damaged.`);
    return world;
  };
  const readTurn = (json: string): Turn => Turn.parse(JSON.parse(json));
  const writeTurn = (turn: Turn) => {
    const t = Turn.parse(turn);
    const res = q.updateTurn.run(t.state, JSON.stringify(t), stamp(), t.seq, t.id);
    if (res.changes !== 1) throw new Error(`No stored turn with seq ${t.seq} and id "${t.id}".`);
    return t;
  };

  /** Adds the entry, or replaces the one with the same id in place (it keeps its position on the shelf). */
  const putMemory = (entryIn: MemoryEntry) => {
    const e = MemoryEntry.parse(entryIn);
    const tags = JSON.stringify(e.tags);
    const sources = JSON.stringify(e.sources);
    const old = q.memoryById.get(e.id) as MemoryRow | undefined;
    let seq: number;
    if (old) {
      // Filing the same turn again must not undo a fold: a stored fold stands unless the entry names one.
      const folded = e.foldedInto ?? old.folded_into;
      q.updateMemory.run(e.kind, e.audience, e.gameDate ?? null, e.title, e.text, tags, sources, e.spoiler ? 1 : 0, e.turnSeq ?? null, folded, e.createdAt, old.seq);
      q.deleteFts.run(old.seq);
      seq = old.seq;
    } else {
      seq = Number(q.insertMemory.run(e.id, e.kind, e.audience, e.gameDate ?? null, e.title, e.text, tags, sources, e.spoiler ? 1 : 0, e.turnSeq ?? null, e.foldedInto ?? null, e.createdAt).lastInsertRowid);
    }
    q.insertFts.run(seq, e.title, e.text, e.tags.join(" "));
  };

  const store: DeskStore = {
    init(world, opening) {
      db.transaction(() => {
        if (initialised()) return;
        const w = World.parse(world);
        q.insertWorld.run(w.version, JSON.stringify(w), stamp());
        const first = Turn.parse({ id: "turn-1", seq: 1, state: "situation", startedAt: w.now, situation: opening, qa: [] });
        q.insertTurn.run(first.seq, first.id, first.state, JSON.stringify(first), stamp());
        q.setMeta.run("campaignId", w.campaignId);
        q.setMeta.run("initialised", stamp());
      }).immediate();
    },

    world: readWorld,

    currentTurn() {
      mustBeInitialised();
      return readTurn((q.latestTurn.get() as { json: string }).json);
    },

    saveTurn(turn) {
      mustBeInitialised();
      writeTurn(turn);
    },

    commitResolution({ expectedVersion, world, turn, events }) {
      mustBeInitialised();
      db.transaction(() => {
        const current = (q.latestWorld.get() as { version: number }).version;
        if (current !== expectedVersion) throw new Error(`Stale world: expected version ${expectedVersion}, but the stored world is at version ${current}. Nothing was saved.`);
        if (turn.state !== "rolled") throw new Error(`A resolution is saved with the turn in state "rolled", not "${turn.state}".`);
        const stored = q.turnBySeq.get(turn.seq) as { state: string } | undefined;
        if (!stored) throw new Error(`No stored turn with seq ${turn.seq}.`);
        if (stored.state === "rolled" || stored.state === "narrated") throw new Error(`Turn ${turn.seq} has already been rolled. Dice are never thrown twice.`);
        const version = expectedVersion + 1;
        const w = World.parse({ ...world, version });
        q.insertWorld.run(version, JSON.stringify(w), stamp());
        writeTurn(turn);
        for (const e of events) q.insertEvent.run(turn.seq, version, e.type, JSON.stringify(e.payload ?? null), stamp());
      }).immediate();
    },

    openNextTurn({ finished, situation }) {
      mustBeInitialised();
      return db.transaction(() => {
        const latest = readTurn((q.latestTurn.get() as { json: string }).json);
        if (latest.seq !== finished.seq || latest.id !== finished.id) throw new Error(`Turn ${finished.seq} is not the current turn (turn ${latest.seq} is). The next turn is already open.`);
        writeTurn({ ...finished, state: "narrated" });
        const w = readWorld();
        const seq = finished.seq + 1;
        const next = Turn.parse({ id: `turn-${seq}`, seq, state: "situation", startedAt: w.now, situation, qa: [] });
        q.insertTurn.run(next.seq, next.id, next.state, JSON.stringify(next), stamp());
        return next;
      }).immediate();
    },

    turns() {
      mustBeInitialised();
      return (q.allTurns.all() as Array<{ json: string }>).map((r) => readTurn(r.json));
    },

    settings() {
      const row = q.settings.get() as { json: string } | undefined;
      // `roles` is a partial record: a file saved before the researcher and chronicler existed still reads,
      // and roles left out stay out (the agents package applies the fall-backs).
      return row ? Settings.parse(JSON.parse(row.json)) : undefined;
    },

    saveSettings(s) {
      q.saveSettings.run(JSON.stringify(Settings.parse(s)), stamp());
    },

    recordUsage({ role, model, usage, turnSeq }: { role: RoleName; model: ModelRef; usage: Usage; turnSeq: number }) {
      const at = now();
      RoleName.parse(role);
      q.insertUsage.run(at.toISOString(), monthOf(at), turnSeq, role, model.provider, model.model, usage.inputTokens ?? 0, usage.outputTokens ?? 0, usage.cachedInputTokens ?? 0, usage.costUsd ?? null);
    },

    spentThisMonthUsd() {
      return (q.spent.get(monthOf(now())) as { total: number }).total;
    },

    /**
     * Starts an online backup into the `backups` folder beside the file and returns its path.
     * better-sqlite3 copies the pages in the background, so the file is complete a moment after
     * this returns; `backupsSettled()` waits for it. `close()` also lets a running backup finish.
     */
    backup(label) {
      if (closed) throw new Error("The store is closed.");
      const dir = join(dirname(file), "backups");
      mkdirSync(dir, { recursive: true });
      const safe = label.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "backup";
      const time = stamp().replace(/[-:.]/g, "");
      const dest = join(dir, `${time}-${String(++backupCount).padStart(4, "0")}-${safe}.sqlite`);
      const job: Promise<void> = db
        .backup(dest)
        .then(() => prune(dir))
        .catch(() => {
          // A failed copy must not look like a good backup.
          try {
            if (existsSync(dest)) unlinkSync(dest);
          } catch {
            /* nothing more to do */
          }
        })
        .finally(() => {
          pending.delete(job);
        });
      pending.add(job);
      return dest;
    },

    addMemory(entry) {
      db.transaction(() => putMemory(entry)).immediate();
    },

    /**
     * Full-text search over title, text and tags, best first (title counts most, then tags).
     * The query is reduced to plain words joined by OR, so nothing typed into it can widen the
     * search: the audience test is a separate clause that is always applied, and the rows are
     * checked once more before they are returned.
     */
    searchMemory({ query, audiences, kinds, limit, includeSpoilers, includeFolded }) {
      const where = memoryWhere({ audiences, kinds, includeSpoilers, includeFolded });
      const match = ftsQuery(query);
      if (!where || match === undefined) return [];
      const n = Math.max(1, Math.min(SEARCH_MAX_LIMIT, Math.floor(limit ?? SEARCH_DEFAULT_LIMIT) || SEARCH_DEFAULT_LIMIT));
      const rows = db
        .prepare(`SELECT m.* FROM memory_fts JOIN memory m ON m.seq = memory_fts.rowid WHERE memory_fts MATCH ? AND ${where.sql} ORDER BY bm25(memory_fts, 4.0, 1.0, 2.0), m.seq DESC LIMIT ?`)
        .all(match, ...where.params, n) as MemoryRow[];
      return rows.filter((r) => where.audiences.has(r.audience)).map(entryOf);
    },

    /** In the order filed: newest last. */
    listMemory({ audiences, kinds, includeSpoilers, includeFolded }) {
      const where = memoryWhere({ audiences, kinds, includeSpoilers, includeFolded });
      if (!where) return [];
      const rows = db.prepare(`SELECT m.* FROM memory m WHERE ${where.sql} ORDER BY m.seq ASC`).all(...where.params) as MemoryRow[];
      return rows.filter((r) => where.audiences.has(r.audience)).map(entryOf);
    },

    /** A chapter folds entries of its own audience only, and an entry is folded once. All or nothing. */
    foldMemory({ chapter, entryIds }) {
      db.transaction(() => {
        const c = MemoryEntry.parse(chapter);
        if (c.kind !== "chapter") throw new Error(`Only a chapter can fold other entries; "${c.id}" is of kind "${c.kind}".`);
        if (c.foldedInto !== undefined) throw new Error(`The chapter "${c.id}" is itself marked as folded.`);
        const ids = [...new Set(entryIds)];
        if (ids.length === 0) throw new Error("A chapter must fold at least one entry.");
        if (q.memoryById.get(c.id)) throw new Error(`An entry with id "${c.id}" already exists.`);
        for (const id of ids) {
          const row = q.memoryById.get(id) as MemoryRow | undefined;
          if (!row) throw new Error(`No memory entry with id "${id}". Nothing was folded.`);
          if (row.audience !== c.audience) throw new Error(`Entry "${id}" is for the "${row.audience}" audience and cannot be folded into a "${c.audience}" chapter. Nothing was folded.`);
          if (row.folded_into !== null) throw new Error(`Entry "${id}" is already folded into "${row.folded_into}". Nothing was folded.`);
        }
        putMemory(c);
        for (const id of ids) q.foldOne.run(c.id, id);
      }).immediate();
    },

    async backupsSettled() {
      while (pending.size) await Promise.all([...pending]);
    },

    close() {
      if (closed) return;
      closed = true;
      if (pending.size === 0) db.close();
      else void Promise.all([...pending]).then(() => db.close());
    },
  };

  return store;
}

/** Keeps the newest backups. Names begin with a UTC timestamp and a counter, so name order is age order. */
function prune(dir: string) {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sqlite"))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - BACKUPS_KEPT))) {
    try {
      unlinkSync(join(dir, f));
    } catch {
      /* another process may have removed it */
    }
  }
}

const sizeOf = (e: MemoryEntry) => e.title.length + e.text.length;

export const PACK_RECENT_TURNS = 4;
export const PACK_RELEVANT_LIMIT = 8;
export const PACK_MAX_CHARS = 24000;

const RELEVANT_KINDS: MemoryKind[] = ["turn", "story", "research"];
/** The order in which audiences take their turn in `relevant`: what the player has not seen comes first. */
const RELEVANT_ORDER: MemoryAudience[] = ["hidden", "outside", "player"];
/** Below this many entries, an audience's shelf is too small for "found in most of them" to mean anything. */
const COMMON_MIN_ENTRIES = 4;

/** The words of a text as the full-text index sees them: letters and digits, lower case, each once. */
function wordsOf(raw: string): string[] {
  return [...new Set(String(raw).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
}

/**
 * How `limit` relevant entries are shared among the audiences asked for. One audience has them all.
 * Otherwise the hidden record has three in eight (rounded up), research and other outside notes
 * two in eight (at least one), and the player's own record the rest; where the player's record is
 * not asked for, the rest goes to the first audience in the list.
 */
export function relevantShares(audiences: MemoryAudience[], limit: number): Partial<Record<MemoryAudience, number>> {
  const set = [...new Set(audiences)];
  if (set.length === 0) return {};
  if (set.length === 1) return { [set[0]!]: limit };
  const out: Partial<Record<MemoryAudience, number>> = {};
  let left = limit;
  const give = (a: MemoryAudience, n: number) => {
    const v = Math.max(0, Math.min(left, n));
    out[a] = (out[a] ?? 0) + v;
    left -= v;
  };
  const rest: MemoryAudience = set.includes("player") ? "player" : set[0]!;
  if (set.includes("hidden") && rest !== "hidden") give("hidden", Math.ceil((limit * 3) / 8));
  if (set.includes("outside") && rest !== "outside") give("outside", Math.max(1, Math.floor((limit * 2) / 8)));
  give(rest, left);
  return out;
}

/**
 * What one role is handed from the shelf for one call. Every entry comes from a store query for
 * exactly the audiences given, so the pack never holds any other audience.
 *   chapters: every unfolded chapter, oldest first.
 *   recent:   the unfolded entries of the last `recentTurns` turns (default 4), oldest first. With
 *             more than one audience a turn has one entry for each, and all of them are kept.
 *   relevant: older turns (folded ones too), story and research found by `terms`, leaving out
 *             anything already in `recent`; at most `relevantLimit` (default 8). Each audience is
 *             searched on its own and has its own share (see `relevantShares`), so a long player
 *             story cannot crowd out the hidden record or the research notes. Within the hidden
 *             and outside shares, research notes come before other entries. A share an audience
 *             cannot fill goes to the others. The list runs the audiences in turn, best first.
 *             Words found in more than half of an audience's entries (the character's own name,
 *             "the", his standing units) are left out of that audience's search, as are any
 *             `commonTerms` given; if that leaves no word, the search runs on all of them.
 * Spoilers are left out unless `includeSpoilers`.
 * If titles and text together exceed `maxChars` (default 24000), relevant entries are dropped from
 * the end, and then the oldest chapters are cut down to their titles, until it fits or nothing more can go.
 */
export function buildMemoryPack(
  store: Store,
  args: { audiences: MemoryAudience[]; terms: string[]; includeSpoilers?: boolean; recentTurns?: number; relevantLimit?: number; maxChars?: number; commonTerms?: string[] },
): MemoryPack {
  const audiences = [...new Set(args.audiences)];
  const includeSpoilers = args.includeSpoilers === true;
  const recentTurns = Math.max(0, Math.floor(args.recentTurns ?? PACK_RECENT_TURNS));
  const relevantLimit = Math.max(0, Math.floor(args.relevantLimit ?? PACK_RELEVANT_LIMIT));
  const maxChars = Math.max(0, args.maxChars ?? PACK_MAX_CHARS);
  const allowed = (e: MemoryEntry) => audiences.includes(e.audience) && (includeSpoilers || !e.spoiler);

  const chapters = store.listMemory({ audiences, kinds: ["chapter"], includeSpoilers }).filter(allowed);

  const turns = store.listMemory({ audiences, kinds: ["turn"], includeSpoilers }).filter(allowed);
  const keyOf = (e: MemoryEntry) => (e.turnSeq !== undefined ? `seq:${e.turnSeq}` : `id:${e.id}`);
  const lastKeys: string[] = [];
  for (let i = turns.length - 1; i >= 0 && lastKeys.length < recentTurns; i--) {
    const k = keyOf(turns[i]!);
    if (!lastKeys.includes(k)) lastKeys.push(k);
  }
  const recent = turns.filter((e) => lastKeys.includes(keyOf(e)));

  const taken = new Set([...chapters, ...recent].map((e) => e.id));
  let relevant: MemoryEntry[] = [];
  const words = wordsOf(args.terms.join(" ")).slice(0, SEARCH_MAX_TERMS);
  if (relevantLimit > 0 && words.length > 0) {
    const given = new Set(wordsOf((args.commonTerms ?? []).join(" ")));
    const order = RELEVANT_ORDER.filter((a) => audiences.includes(a));
    const found = new Map<MemoryAudience, MemoryEntry[]>();
    for (const audience of order) {
      const shelf = store.listMemory({ audiences: [audience], kinds: RELEVANT_KINDS, includeSpoilers, includeFolded: true }).filter((e) => e.audience === audience);
      const docs = shelf.map((e) => new Set(wordsOf(`${e.title} ${e.text} ${e.tags.join(" ")}`)));
      const common = (w: string) => given.has(w) || (docs.length >= COMMON_MIN_ENTRIES && docs.filter((d) => d.has(w)).length * 2 > docs.length);
      const telling = words.filter((w) => !common(w));
      const hits = store
        .searchMemory({ query: (telling.length ? telling : words).join(" "), audiences: [audience], kinds: RELEVANT_KINDS, includeSpoilers, includeFolded: true, limit: Math.min(SEARCH_MAX_LIMIT, relevantLimit + taken.size) })
        .filter((e) => e.audience === audience && allowed(e) && !taken.has(e.id));
      // Sourced notes lead the hidden and outside shares; the order within each group is the search's.
      found.set(audience, audience === "player" ? hits : [...hits.filter((e) => e.kind === "research"), ...hits.filter((e) => e.kind !== "research")]);
    }
    const share = relevantShares(order, relevantLimit);
    const take = new Map<MemoryAudience, number>(order.map((a) => [a, Math.min(share[a] ?? 0, found.get(a)!.length)]));
    // What one audience could not use goes to the others, one entry at a time, in the same order.
    for (let spare = relevantLimit - [...take.values()].reduce((n, v) => n + v, 0); spare > 0; ) {
      const before = spare;
      for (const a of order) {
        if (spare > 0 && take.get(a)! < found.get(a)!.length) {
          take.set(a, take.get(a)! + 1);
          spare--;
        }
      }
      if (spare === before) break;
    }
    for (let i = 0; relevant.length < relevantLimit; i++) {
      const row = order.filter((a) => i < take.get(a)!).map((a) => found.get(a)![i]!);
      if (!row.length) break;
      relevant.push(...row);
    }
  }

  const total = () => [...chapters, ...recent, ...relevant].reduce((n, e) => n + sizeOf(e), 0);
  while (total() > maxChars && relevant.length) relevant.pop();
  for (let i = 0; i < chapters.length && total() > maxChars; i++) chapters[i] = { ...chapters[i]!, text: "" };

  return { chapters, recent, relevant };
}

export const FOLD_KEEP_RECENT = 6;
export const FOLD_BATCH = 8;

/**
 * The oldest `batch` unfolded turn entries of one audience, once more than `keepRecent + batch`
 * of them exist; otherwise none. Hand them to the chronicler, then call `foldMemory`.
 */
export function foldCandidates(store: Store, audience: MemoryAudience, keepRecent = FOLD_KEEP_RECENT, batch = FOLD_BATCH): MemoryEntry[] {
  const turns = store.listMemory({ audiences: [audience], kinds: ["turn"], includeSpoilers: true }).filter((e) => e.audience === audience && e.foldedInto === undefined);
  if (batch < 1 || turns.length <= keepRecent + batch) return [];
  return turns.slice(0, batch);
}
