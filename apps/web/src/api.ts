/** The one place the screen talks to the server. `?mock=1` swaps in the built-in mock. */
import type { MemoryEntry, ModelRef, ProviderId, QAEntry, ServerEvent, Settings, SettingsPublic, StateResponse, TurnPublic } from "@desk/contracts";
import { createMockApi } from "./mock.ts";

export interface Api {
  state(): Promise<StateResponse>;
  /** "research" looks the question up in real sources and may take a while. */
  ask(question: string, mode: "auto" | "reveal" | "research"): Promise<{ entry: QAEntry }>;
  draft(text: string): Promise<StateResponse>;
  cancel(): Promise<StateResponse>;
  commit(revision: number): Promise<void>;
  retry(): Promise<void>;
  journal(): Promise<{ turns: TurnPublic[] }>;
  /** Research notes. Spoilers come with their text withheld. */
  notes(): Promise<{ notes: MemoryEntry[] }>;
  /** The full text of a spoiler note, on the player's say-so. */
  openNote(id: string): Promise<{ note: MemoryEntry }>;
  /** The player's own record: chapters, turns and imported story. */
  chronicle(q: string): Promise<{ entries: MemoryEntry[] }>;
  settings(): Promise<SettingsPublic>;
  saveSettings(s: Settings): Promise<SettingsPublic>;
  setKey(provider: ProviderId, key: string): Promise<SettingsPublic>;
  test(ref: ModelRef): Promise<{ ok: boolean; detail: string }>;
  /** Returns an unsubscribe function. */
  subscribe(onEvent: (e: ServerEvent) => void): () => void;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("The desk cannot reach its server. Check that it is running.");
  }
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const d = data as { message?: unknown; error?: unknown } | undefined;
    const msg = typeof d?.message === "string" ? d.message : typeof d?.error === "string" ? d.error : `The server answered ${res.status}.`;
    throw new Error(msg);
  }
  return data as T;
}

export function createHttpApi(): Api {
  return {
    state: () => call("GET", "/api/state"),
    ask: (question, mode) => call("POST", "/api/ask", { question, mode }),
    draft: (text) => call("POST", "/api/orders/draft", { text }),
    cancel: () => call("POST", "/api/orders/cancel"),
    commit: async (revision) => void (await call("POST", "/api/orders/commit", { revision })),
    retry: async () => void (await call("POST", "/api/turn/retry")),
    journal: () => call("GET", "/api/journal"),
    notes: () => call("GET", "/api/notes"),
    openNote: (id) => call("POST", `/api/notes/${encodeURIComponent(id)}/open`),
    chronicle: (q) => call("GET", `/api/chronicle?q=${encodeURIComponent(q)}`),
    settings: () => call("GET", "/api/settings"),
    saveSettings: (s) => call("PUT", "/api/settings", s),
    setKey: (provider, key) => call("PUT", "/api/keys", { provider, key }),
    test: (ref) => call("POST", "/api/settings/test", ref),
    subscribe(onEvent) {
      const es = new EventSource("/api/events");
      es.onmessage = (m) => {
        try {
          const e = JSON.parse(String(m.data)) as ServerEvent;
          if (e && typeof e === "object" && typeof e.type === "string") onEvent(e);
        } catch {
          /* ignore a malformed line */
        }
      };
      return () => es.close();
    },
  };
}

export function isMock(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mock") === "1";
}

export function createApi(): Api {
  return isMock() ? createMockApi() : createHttpApi();
}
