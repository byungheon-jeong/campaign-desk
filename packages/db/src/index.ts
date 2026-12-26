/**
 * @desk/db. The campaign's memory: one SQLite file.
 * World snapshots are kept one per version; events are append-only; everything read back is
 * checked against the shared schemas.
 */
import Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Settings, Turn, World } from "@desk/contracts";
import type { ModelRef, RoleName, Situation, Store, Usage } from "@desk/contracts";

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
      return row ? Settings.parse(JSON.parse(row.json)) : undefined;
    },

    saveSettings(s) {
      q.saveSettings.run(JSON.stringify(Settings.parse(s)), stamp());
    },

    recordUsage({ role, model, usage, turnSeq }: { role: RoleName; model: ModelRef; usage: Usage; turnSeq: number }) {
      const at = now();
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
