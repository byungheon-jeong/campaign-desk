import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GameMaster, MemoryPack } from "@desk/contracts";
import { createFakeGameMaster } from "@desk/agents";
import { createApp } from "../src/app.ts";

const H = { host: "127.0.0.1:4311", "content-type": "application/json" };
const noKeys = { get: () => undefined, has: (p: string) => p === "fake", set: () => {} };

function desk(wrap?: (gm: GameMaster) => GameMaster) {
  const fake = createFakeGameMaster();
  const d = createApp({ dataDir: mkdtempSync(join(tmpdir(), "desk-")), keys: noKeys, makeGameMaster: () => (wrap ? wrap(fake) : fake), seed: () => 7 });
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await d.app.request(path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { ...d, call };
}
const audiences = (p?: MemoryPack) => new Set([...(p?.chapters ?? []), ...(p?.recent ?? []), ...(p?.relevant ?? [])].map((e) => e.audience));

describe("long memory and research", () => {
  it("loads the campaign's story once, and shows the player only his own side of it", async () => {
    const d = desk();
    const all = d.store.listMemory({ audiences: ["player", "hidden", "outside"], kinds: ["story"], includeSpoilers: true });
    expect(all.length).toBeGreaterThan(40);
    const shown = (await d.call("GET", "/api/chronicle")).json.entries as any[];
    expect(shown.length).toBeGreaterThan(20);
    expect(shown.every((e) => e.audience === "player")).toBe(true);
    const found = (await d.call("GET", "/api/chronicle?q=" + encodeURIComponent('Sabugal OR audience:hidden "*'))).json.entries as any[];
    expect(found.every((e) => e.audience === "player")).toBe(true);
    d.store.close();
  });

  it("hands each role only the memory it may see", async () => {
    const seen: Record<string, Set<string>> = {};
    const d = desk((gm) => ({
      ...gm,
      interpret: (i) => ((seen.interpret = audiences(i.memory)), gm.interpret(i)),
      referee: (i) => ((seen.referee = audiences(i.memory)), gm.referee(i)),
      narrate: (i, f) => ((seen.narrate = audiences(i.memory)), gm.narrate(i, f)),
      ask: (i) => ((seen.ask = audiences(i.memory)), gm.ask(i)),
    }));
    await d.call("POST", "/api/ask", { question: "What does Wellington want of me at Sabugal?" });
    await d.call("POST", "/api/orders/draft", { text: "E. Riflemen to the upper ford, Taylor covers with the horse." });
    await d.call("POST", "/api/orders/commit", { revision: 1 });
    await d.game.idle();
    expect([...seen.interpret!]).toEqual(["player"]);
    expect([...seen.narrate!]).toEqual(["player"]);
    expect(seen.ask!.has("hidden")).toBe(false);
    expect(seen.referee!.has("hidden")).toBe(true);
    expect(seen.referee!.has("player")).toBe(true);
    d.store.close();
  });

  it("files both records of a turn; the hidden one never reaches the player", async () => {
    const d = desk();
    await d.call("POST", "/api/orders/draft", { text: "E" });
    await d.call("POST", "/api/orders/commit", { revision: 1 });
    await d.game.idle();
    await d.game.settled();
    const turns = d.store.listMemory({ audiences: ["player", "hidden"], kinds: ["turn"] });
    expect(turns.map((t) => t.audience).sort()).toEqual(["hidden", "player"]);
    const shown = JSON.stringify((await d.call("GET", "/api/chronicle")).json);
    const hidden = turns.find((t) => t.audience === "hidden")!;
    expect(shown).not.toContain(hidden.id);
    expect(shown).toContain(turns.find((t) => t.audience === "player")!.id);
    d.store.close();
  });

  it("looking something up files a sourced note and moves nothing", async () => {
    const d = desk();
    const before = d.store.world().now;
    const r = await d.call("POST", "/api/ask", { question: "How wide is the Côa at Sabugal?", mode: "research" });
    expect(r.status).toBe(200);
    expect(r.json.entry.mode).toBe("research");
    expect(d.store.world().now).toBe(before);
    const notes = (await d.call("GET", "/api/notes")).json.notes as any[];
    expect(notes).toHaveLength(1);
    expect(notes[0].id).toBe(r.json.entry.id);
    d.store.close();
  });

  it("a spoiler note stays shut until the player opens it, and is kept from the answerer", async () => {
    let askSaw = "";
    const d = desk((gm) => ({
      ...gm,
      research: async (i) => {
        const r = await gm.research(i);
        return { ...r, value: { ...r.value, spoiler: true, answer: "ZZ-WHAT-REALLY-HAPPENED", safeAnswer: "The ground only." } };
      },
      ask: (i) => ((askSaw = JSON.stringify(i.memory) + JSON.stringify(i.history)), gm.ask(i)),
    }));
    const r = await d.call("POST", "/api/ask", { question: "What happened at Sabugal?", mode: "research" });
    expect(r.json.entry.spoiler).toBe(true);
    expect(JSON.stringify(r.json)).not.toContain("ZZ-WHAT");
    expect(JSON.stringify((await d.call("GET", "/api/notes")).json)).not.toContain("ZZ-WHAT");
    expect(JSON.stringify((await d.call("GET", "/api/state")).json)).not.toContain("ZZ-WHAT");
    await d.call("POST", "/api/ask", { question: "What happened at Sabugal?" });
    expect(askSaw).not.toContain("ZZ-WHAT");
    const opened = await d.call("POST", `/api/notes/${r.json.entry.id}/open`);
    expect(opened.json.note.text).toContain("ZZ-WHAT");
    d.store.close();
  });
});
