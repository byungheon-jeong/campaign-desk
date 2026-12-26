import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GameMaster, ServerEvent, Settings, StateResponse } from "@desk/contracts";
import { createFakeGameMaster } from "@desk/agents";
import { openStore } from "@desk/db";
import { createApp } from "../src/app.ts";

const H = { host: "127.0.0.1:4311", "content-type": "application/json" };
const noKeys = { get: () => undefined, has: (p: string) => p === "fake", set: () => {} };

function desk(dir = mkdtempSync(join(tmpdir(), "desk-")), gm?: (s: Settings) => GameMaster) {
  const d = createApp({ dataDir: dir, keys: noKeys, makeGameMaster: gm ?? (() => createFakeGameMaster()), seed: () => 7 });
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await d.app.request(path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { ...d, dir, call };
}

describe("a turn, end to end, on the placeholder game master", () => {
  it("opens on 27 March at 3 pm with no dice thrown", async () => {
    const d = desk();
    const s = (await d.call("GET", "/api/state")).json as StateResponse;
    expect(s.view.now).toBe("1811-03-27T15:00");
    expect(s.turn.state).toBe("situation");
    expect(s.turn.situation.options.length).toBeGreaterThanOrEqual(5);
    expect(d.store.currentTurn().rolls).toBeUndefined();
    d.store.close();
  });

  it("asking moves nothing; commit needs the current read-back; then dice, report and a new turn", async () => {
    const d = desk();
    const before = d.store.world();
    const a = await d.call("POST", "/api/ask", { question: "Where are my riflemen?" });
    expect(a.status).toBe(200);
    expect(d.store.world().now).toBe(before.now);
    expect(d.store.currentTurn().state).toBe("situation");

    expect((await d.call("POST", "/api/orders/commit", { revision: 1 })).status).toBe(409); // nothing drafted
    const dr = await d.call("POST", "/api/orders/draft", { text: "E, and hide the guns well" });
    expect(dr.json.turn.state).toBe("drafted");
    expect(d.store.currentTurn().rolls).toBeUndefined();
    const dr2 = await d.call("POST", "/api/orders/draft", { text: "E, but Charles stays with the horse" });
    expect(dr2.json.turn.draft.revision).toBe(2);
    expect((await d.call("POST", "/api/orders/commit", { revision: 1 })).status).toBe(409); // stale read-back

    expect((await d.call("POST", "/api/orders/commit", { revision: 2 })).status).toBe(202);
    await d.game.idle();
    const s = (await d.call("GET", "/api/state")).json as StateResponse;
    expect(s.turn.seq).toBe(2);
    expect(s.turn.state).toBe("situation");
    expect(s.view.now > "1811-03-27T15:00").toBe(true);
    expect((s.turn as any).plan).toBeUndefined();
    expect((s.turn as any).rolls).toBeUndefined();
    const j = (await d.call("GET", "/api/journal")).json;
    expect(j.turns).toHaveLength(1);
    expect(j.turns[0].plan).toBeUndefined();
    expect(JSON.stringify(j)).not.toContain('"seed"');
    d.store.close();
  });

  it("a failure after the dice keeps the dice: restart and retry never re-roll", async () => {
    const dir = mkdtempSync(join(tmpdir(), "desk-"));
    const fake = createFakeGameMaster();
    const broken: GameMaster = { ...fake, narrate: async () => { throw Object.assign(new Error("The model did not answer."), { retryable: true, stage: "narrator" }); } };
    const d1 = desk(dir, () => broken);
    const events: ServerEvent[] = [];
    await d1.call("POST", "/api/orders/draft", { text: "E" });
    await d1.call("POST", "/api/orders/commit", { revision: 1 });
    await d1.game.idle();
    const stuck = d1.store.currentTurn();
    expect(stuck.state).toBe("rolled");
    expect(stuck.error?.retryable).toBe(true);
    const rolls = JSON.stringify(stuck.rolls);
    const now = d1.store.world().now;
    d1.store.close();

    // "Restart": a new process opens the same file, with a working narrator this time.
    const d2 = desk(dir);
    expect(JSON.stringify(d2.store.currentTurn().rolls)).toBe(rolls);
    expect((await d2.call("POST", "/api/turn/retry")).status).toBe(202);
    await d2.game.idle();
    const turns = d2.store.turns();
    expect(JSON.stringify(turns[0]!.rolls)).toBe(rolls);
    expect(turns[0]!.state).toBe("narrated");
    expect(d2.store.world().now).toBe(now);
    expect(d2.store.currentTurn().seq).toBe(2);
    void events;
    d2.store.close();
  });

  it("refuses requests that do not come from this computer", async () => {
    const d = desk();
    const r = await d.app.request("/api/state", { headers: { host: "evil.example" } });
    expect(r.status).toBe(403);
    const r2 = await d.app.request("/api/orders/cancel", { method: "POST", headers: { ...H, origin: "https://evil.example" } });
    expect(r2.status).toBe(403);
    d.store.close();
  });

  it("the state sent to the browser carries none of the hidden record", async () => {
    const d = desk();
    const text = JSON.stringify((await d.call("GET", "/api/state")).json);
    const w = d.store.world();
    for (const f of w.facts) for (const m of f.leakMarkers) expect(text.toLowerCase()).not.toContain(m.toLowerCase());
    expect(text).not.toContain("hiddenBackground");
    expect(text).not.toContain("hiddenNote");
    for (const u of w.units) if (u.intent) expect(text).not.toContain(u.intent);
    void openStore;
    d.store.close();
  });
});
