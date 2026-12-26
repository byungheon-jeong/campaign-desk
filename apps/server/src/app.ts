/** HTTP surface. Local only: bound to 127.0.0.1, and requests from other sites are refused. */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import { ModelRef, ProviderId, Settings } from "@desk/contracts";
import type { GameMaster, ServerEvent, Store } from "@desk/contracts";
import { createFakeGameMaster, createGameMaster, DEFAULT_SETTINGS, testConnection } from "@desk/agents";
import { openingSituation, openingWorld, storyEntries } from "@desk/content";
import { openStore } from "@desk/db";
import { createGame, GameError } from "./game.ts";
import { createKeyStore, type KeyStore } from "./keys.ts";

export function defaultDataDir(): string {
  if (process.env.DESK_DATA) return resolve(process.env.DESK_DATA);
  return process.platform === "darwin" ? join(homedir(), "Library", "Application Support", "campaign-desk") : join(homedir(), ".local", "share", "campaign-desk");
}

const FAKE_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  roles: Object.fromEntries(Object.keys(DEFAULT_SETTINGS.roles).map((r) => [r, { provider: "fake", model: "placeholder" }])) as Settings["roles"],
};

export type AppOptions = { dataDir?: string; store?: Store; keys?: KeyStore; makeGameMaster?: (s: Settings) => GameMaster; seed?: () => number; port?: number };

export function createApp(opts: AppOptions = {}) {
  const dataDir = opts.dataDir ?? defaultDataDir();
  mkdirSync(dataDir, { recursive: true });
  const store = opts.store ?? openStore(join(dataDir, "campaign.sqlite"));
  const keys = opts.keys ?? createKeyStore(dataDir);
  store.init(openingWorld(), openingSituation());
  // The campaign's own history goes on the shelf once.
  if (store.listMemory({ audiences: ["player", "hidden", "outside"], kinds: ["story"], includeSpoilers: true, includeFolded: true }).length === 0) {
    for (const e of storyEntries()) store.addMemory(e);
  }
  // With no key yet, the desk still opens: a placeholder game master stands in until one is chosen.
  if (!store.settings()) store.saveSettings(keys.has("anthropic") ? DEFAULT_SETTINGS : FAKE_SETTINGS);

  const listeners = new Set<(e: ServerEvent) => void>();
  const emit = (e: ServerEvent) => listeners.forEach((l) => l(e));
  const makeGameMaster = opts.makeGameMaster ?? ((settings: Settings) => createGameMaster({ settings, getKey: (p) => keys.get(p) }));
  const hiddenLog = (line: string) => {
    try {
      appendFileSync(join(dataDir, "referee.log"), `${new Date().toISOString()} ${line}\n`);
    } catch {
      /* logging must never stop play */
    }
  };
  const game = createGame({ store, keys, makeGameMaster, emit, seed: opts.seed, hiddenLog });

  const app = new Hono();
  const port = opts.port ?? 4311;
  const okHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  // The screen's own development server, only when asked for.
  if (process.env.DESK_DEV === "1") ["127.0.0.1:5173", "localhost:5173"].forEach((h) => okHosts.add(h));

  app.use("/api/*", async (c, next) => {
    const host = c.req.header("host") ?? "";
    if (!okHosts.has(host)) return c.json({ message: "Refused: this desk answers only on this computer." }, 403);
    const origin = c.req.header("origin");
    if (origin && !okHosts.has(origin.replace(/^https?:\/\//, ""))) return c.json({ message: "Refused: request from another site." }, 403);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof GameError) return c.json({ message: err.message }, err.status as 400);
    const e = err as { message?: string };
    return c.json({ message: e.message ?? "Something went wrong." }, 500);
  });

  app.get("/api/state", (c) => c.json(game.state()));
  app.post("/api/ask", async (c) => {
    const b = (await c.req.json()) as { question?: string; mode?: string };
    return c.json(await game.ask(String(b.question ?? ""), b.mode === "reveal" ? "reveal" : b.mode === "research" ? "research" : "auto"));
  });
  app.post("/api/orders/draft", async (c) => c.json(await game.draft(String(((await c.req.json()) as { text?: string }).text ?? ""))));
  app.post("/api/orders/cancel", (c) => c.json(game.cancel()));
  app.post("/api/orders/commit", async (c) => {
    game.commit(Number(((await c.req.json()) as { revision?: number }).revision));
    return c.json({ ok: true }, 202);
  });
  app.post("/api/turn/retry", (c) => {
    game.retry();
    return c.json({ ok: true }, 202);
  });
  app.get("/api/journal", (c) => c.json(game.journal()));
  app.get("/api/notes", (c) => c.json(game.notes()));
  app.post("/api/notes/:id/open", (c) => c.json(game.openNote(c.req.param("id"))));
  app.get("/api/chronicle", (c) => c.json(game.chronicle(c.req.query("q") ?? "")));
  app.get("/api/settings", (c) => c.json(game.settingsPublic()));
  app.put("/api/settings", async (c) => {
    store.saveSettings(Settings.parse(await c.req.json()));
    return c.json(game.settingsPublic());
  });
  app.put("/api/keys", async (c) => {
    const b = (await c.req.json()) as { provider?: string; key?: string };
    const provider = ProviderId.parse(b.provider);
    keys.set(provider, String(b.key ?? ""));
    // First key while everything is still on the placeholder: switch to the usual Claude set-up.
    const s = store.settings()!;
    if (provider === "anthropic" && Object.values(s.roles).every((r) => r?.provider === "fake")) store.saveSettings({ ...s, roles: DEFAULT_SETTINGS.roles });
    return c.json(game.settingsPublic());
  });
  app.post("/api/settings/test", async (c) => {
    const ref = ModelRef.parse(await c.req.json());
    if (ref.provider === "fake") return c.json({ ok: true, detail: "The placeholder needs no connection." });
    return c.json(await testConnection(ref, { settings: store.settings()!, getKey: (p) => keys.get(p) }));
  });
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      const queue: ServerEvent[] = [];
      let wake: (() => void) | undefined;
      const listener = (e: ServerEvent) => {
        queue.push(e);
        wake?.();
      };
      listeners.add(listener);
      let open = true;
      stream.onAbort(() => {
        open = false;
        listeners.delete(listener);
        wake?.();
      });
      while (open) {
        while (queue.length) await stream.writeSSE({ data: JSON.stringify(queue.shift()) });
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 20000);
        });
        if (open && queue.length === 0) await stream.writeSSE({ event: "ping", data: "{}" });
      }
    }),
  );

  const webDist = resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
  if (existsSync(webDist)) {
    app.use("/*", serveStatic({ root: webDist }));
    app.get("*", (c) => c.html(readFileSync(join(webDist, "index.html"), "utf8")));
  } else {
    app.get("/", (c) => c.text("The screen has not been built yet. Run: npm run build -w @desk/web"));
  }

  return { app, game, store, dataDir, port };
}

export { createFakeGameMaster };
