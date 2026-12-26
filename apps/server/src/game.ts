/**
 * The turn pipeline. This is the only place where the engine, the store and the game master meet.
 *
 * Order of events, enforced here and by the engine's state machine:
 *   situation → drafted → committed → planned → rolled → narrated
 * No dice exist before "committed". Dice and the new world are saved before any narration,
 * so a failure or a restart resumes from the last saved stage and never rolls again.
 */
import { randomInt, randomUUID } from "node:crypto";
import type { MemoryAudience, MemoryEntry, MemoryPack, PlayerView, World } from "@desk/contracts";
import type { AskMode, GameMaster, PlayerDigest, ProviderId, PublicRolls, QAEntry, RoleName, ServerEvent, Settings, SettingsPublic, Situation, StateResponse, Store, Turn, AgentResult } from "@desk/contracts";
import { buildPlayerView, canTransition, chronicleEntries, leakCheck, memoryTerms, publicRolls, resolveTurn, settingLine, toPublicTurn, validatePlan } from "@desk/engine";
import { buildMemoryPack, foldCandidates } from "@desk/db";
import type { KeyStore } from "./keys.ts";

export class GameError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type Deps = {
  store: Store & { backupsSettled?: () => Promise<void> };
  keys: KeyStore;
  makeGameMaster: (settings: Settings) => GameMaster;
  emit: (e: ServerEvent) => void;
  seed?: () => number;
  /** Where hidden detail goes: a file on disk the player does not read in play. */
  hiddenLog?: (line: string) => void;
};

const PROVIDERS: ProviderId[] = ["anthropic", "openrouter", "custom", "fake"];

export function createGame(deps: Deps) {
  const { store, keys, emit } = deps;
  let busy = false;

  const settings = (): Settings => {
    const s = store.settings();
    if (!s) throw new GameError("Settings are missing.", 500);
    return s;
  };
  const gm = () => deps.makeGameMaster(settings());
  /** The character's name, for messages. */
  const who = (): string => {
    const w = store.world();
    return w.people.find((p) => p.id === w.player.personId)?.name ?? "The character";
  };

  function settingsPublic(): SettingsPublic {
    const hasKey = Object.fromEntries(PROVIDERS.map((p) => [p, keys.has(p)])) as Record<ProviderId, boolean>;
    return { ...settings(), hasKey, spentThisMonthUsd: store.spentThisMonthUsd() };
  }

  function lastResolved(): { rolls: PublicRolls; digest: PlayerDigest } | undefined {
    const cur = store.currentTurn();
    if (cur.rolls && cur.digest) return { rolls: publicRolls(cur.rolls), digest: cur.digest };
    const done = store.turns().filter((t) => t.seq < cur.seq && t.rolls && t.digest);
    const prev = done[done.length - 1];
    return prev?.rolls && prev.digest ? { rolls: publicRolls(prev.rolls), digest: prev.digest } : undefined;
  }

  function state(): StateResponse {
    const turn = store.currentTurn();
    return { view: buildPlayerView(store.world()), turn: toPublicTurn(turn), publicRolls: lastResolved()?.rolls, settings: settingsPublic(), busy };
  }

  function record<T>(role: RoleName, turnSeq: number, r: AgentResult<T>): T {
    store.recordUsage({ role, model: r.model, usage: r.usage, turnSeq });
    turnSpend.set(turnSeq, (turnSpend.get(turnSeq) ?? 0) + (r.usage.costUsd ?? 0));
    return r.value;
  }

  function move(turn: Turn, to: Turn["state"]): void {
    if (!canTransition(turn.state, to)) throw new GameError(`The turn cannot go from "${turn.state}" to "${to}".`, 409);
    turn.state = to;
  }

  function checkBudget(): void {
    const s = settings();
    const spent = store.spentThisMonthUsd();
    if (s.budget.perMonthUsd > 0 && spent >= s.budget.perMonthUsd) {
      throw new GameError(`This month's budget of $${s.budget.perMonthUsd} is spent ($${spent.toFixed(2)}). Raise it in Settings to go on.`, 402);
    }
  }

  const turnSpend = new Map<number, number>();
  function checkTurnBudget(seq: number): void {
    const cap = settings().budget.perTurnUsd;
    const spent = turnSpend.get(seq) ?? 0;
    if (cap > 0 && spent >= cap) {
      throw Object.assign(new Error(`This turn has cost $${spent.toFixed(2)}, which is over the limit of $${cap} for one turn, so it has stopped. Raise the limit in Settings, then retry.`), { retryable: true, stage: "budget" });
    }
  }

  /* ── long memory ──
   * Code picks what each role is handed from the shelf. Player-side roles get the player's own
   * record only; the out-of-character answerer may also get research that spoils nothing;
   * the referee and the reveal get everything.
   */
  const PLAYER: MemoryAudience[] = ["player"];
  const ANSWERER: MemoryAudience[] = ["player", "outside"];
  const ALL: MemoryAudience[] = ["player", "hidden", "outside"];
  function pack(audiences: MemoryAudience[], view: PlayerView, situation: Situation, text?: string): MemoryPack {
    return buildMemoryPack(store, { audiences, terms: memoryTerms(view, situation, text), includeSpoilers: audiences === ALL });
  }

  /** Work that follows a turn without holding up play: look up what the referee had to guess, fold old turns into chapters. */
  let background: Promise<void> = Promise.resolve();
  const refusedFolds = new Set<string>();
  function afterTurn(finished: Turn): void {
    background = background.then(async () => {
      const world = store.world();
      for (const question of finished.plan?.researchRequests ?? []) {
        try {
          checkBudget();
          const known = store.searchMemory({ query: question, audiences: ["outside"], kinds: ["research", "story"], limit: 6, includeSpoilers: true });
          const note = record("researcher", finished.seq, await gm().research({ question, setting: settingLine(world), now: world.now, known, searchStory }));
          // Asked for by the referee, so it stays with the referee: its very subject could hint at hidden things.
          store.addMemory({ id: randomUUID(), kind: "research", audience: "hidden", gameDate: world.now, title: note.title, text: `Question: ${question}\n\n${note.answer}`, tags: note.tags, sources: note.sources, spoiler: note.spoiler, turnSeq: finished.seq, createdAt: new Date().toISOString() });
        } catch (e) {
          deps.hiddenLog?.(`after turn ${finished.seq}: research "${question}": ${(e as Error).message}`);
        }
      }
      for (const audience of ["player", "hidden"] as const) {
        try {
          const batch = foldCandidates(store, audience);
          const key = batch.map((e) => e.id).join(",");
          if (batch.length === 0 || refusedFolds.has(key)) continue;
          checkBudget();
          const ch = record("chronicler", finished.seq, await gm().summarise({ audience, entries: batch, setting: settingLine(world) }));
          if (audience === "player" && leaks(`${ch.title} ${ch.text}`).length) {
            refusedFolds.add(key);
            continue;
          }
          store.foldMemory({ chapter: { id: randomUUID(), kind: "chapter", audience, gameDate: batch[0]!.gameDate, title: ch.title, text: ch.text, tags: ch.tags, sources: [], spoiler: false, createdAt: new Date().toISOString() }, entryIds: batch.map((e) => e.id) });
        } catch (e) {
          deps.hiddenLog?.(`after turn ${finished.seq}: folding ${audience} entries: ${(e as Error).message}`);
        }
      }
    });
  }
  const searchStory = (query: string): MemoryEntry[] => store.searchMemory({ query, audiences: ["player"], kinds: ["story", "chapter", "turn"], limit: 6, includeFolded: true });

  /** A research note as the player may see it: a spoiler keeps its text until he opens it. */
  function shut(e: MemoryEntry): MemoryEntry {
    return e.spoiler ? { ...e, text: "", sources: [], tags: [] } : e;
  }
  function notes(): { notes: MemoryEntry[] } {
    return { notes: store.listMemory({ audiences: ["outside"], kinds: ["research"], includeSpoilers: true }).map(shut) };
  }
  function openNote(id: string): { note: MemoryEntry } {
    const note = store.listMemory({ audiences: ["outside"], kinds: ["research"], includeSpoilers: true }).find((e) => e.id === id);
    if (!note) throw new GameError("There is no such note.", 404);
    return { note };
  }
  function chronicle(q: string): { entries: MemoryEntry[] } {
    const kinds = ["chapter", "turn", "story"] as const;
    const entries = q.trim()
      ? store.searchMemory({ query: q, audiences: PLAYER, kinds: [...kinds], limit: 40, includeFolded: true })
      : store.listMemory({ audiences: PLAYER, kinds: [...kinds], includeFolded: true });
    return { entries };
  }

  /** Words that would give away hidden truth. Player-facing model text is checked before it is shown. */
  function leaks(text: string): string[] {
    return leakCheck(store.world(), text);
  }

  async function ask(question: string, mode: "auto" | "reveal" | "research"): Promise<{ entry: QAEntry }> {
    const q = question.trim();
    if (!q) throw new GameError("Ask a question first.");
    checkBudget();
    const turn = store.currentTurn();
    const world = store.world();
    let answer: string;
    let entryMode: AskMode;
    let suggestOutside = false;
    let id: string = randomUUID();
    let sources: QAEntry["sources"] = [];
    let spoiler = false;
    const view0 = buildPlayerView(world);
    if (mode === "reveal") {
      answer = record("reveal", turn.seq, await gm().reveal({ world, situation: turn.situation, question: q, memory: pack(ALL, view0, turn.situation, q) })).answer;
      entryMode = "reveal";
    } else if (mode === "research") {
      const known = store.searchMemory({ query: q, audiences: ["outside"], kinds: ["research", "story"], limit: 6 });
      const note = record("researcher", turn.seq, await gm().research({ question: q, setting: settingLine(world), now: world.now, known, searchStory }));
      // The note and the answer share one id, so the screen can open the full note later.
      store.addMemory({ id, kind: "research", audience: "outside", gameDate: world.now, title: note.title, text: note.answer, tags: note.tags, sources: note.sources, spoiler: note.spoiler, turnSeq: turn.seq, createdAt: new Date().toISOString() });
      spoiler = note.spoiler;
      answer = note.spoiler ? (note.safeAnswer ?? "The answer would tell what really happened next, so it is kept shut. Open the note if you want it anyway.") : note.answer;
      sources = note.spoiler ? [] : note.sources.map((s) => ({ title: s.title, url: s.url }));
      entryMode = "research";
    } else {
      const view = buildPlayerView(world);
      const history = turn.qa.filter((e) => e.mode !== "reveal" && !e.spoiler);
      const memory = pack(ANSWERER, view, turn.situation, q);
      let r = record("ask", turn.seq, await gm().ask({ view, situation: turn.situation, question: q, history, memory }));
      if (leaks(r.answer).length) r = record("ask", turn.seq, await gm().ask({ view, situation: turn.situation, question: q, history, memory }));
      if (leaks(r.answer).length) {
        r = { mode: "charles", answer: `${who()} cannot answer that from what he knows. You can step outside the story for the hidden truth.`, suggestOutside: true };
      }
      answer = r.answer;
      entryMode = r.mode;
      suggestOutside = r.suggestOutside;
    }
    const entry: QAEntry = { id, at: new Date().toISOString(), question: q, mode: entryMode, answer, suggestOutside, sources, spoiler };
    // Asking never moves the turn: re-read it and add only the question.
    const fresh = store.currentTurn();
    fresh.qa.push(entry);
    store.saveTurn(fresh);
    return { entry };
  }

  async function draft(text: string): Promise<StateResponse> {
    const raw = text.trim();
    if (!raw) throw new GameError("Write an order first.");
    if (busy) throw new GameError("The last order is still being worked out.", 409);
    const turn = store.currentTurn();
    if (turn.state !== "situation" && turn.state !== "drafted") throw new GameError("This turn's order is already committed.", 409);
    checkBudget();
    busy = true;
    try {
      const view = buildPlayerView(store.world());
      const readBack = record("interpreter", turn.seq, await gm().interpret({ view, situation: turn.situation, orderText: raw, previous: turn.draft?.readBack, memory: pack(PLAYER, view, turn.situation, raw) }));
      const hit = leaks(JSON.stringify(readBack));
      if (hit.length) throw new GameError(`The read-back mentioned something ${who()} cannot know, so it was thrown away. Try again.`, 502);
      const fresh = store.currentTurn();
      move(fresh, "drafted");
      fresh.draft = { rawText: raw, revision: (fresh.draft?.revision ?? 0) + 1, readBack };
      fresh.error = undefined;
      store.saveTurn(fresh);
    } finally {
      busy = false;
    }
    return state();
  }

  function cancel(): StateResponse {
    const turn = store.currentTurn();
    if (turn.state === "situation") return state();
    if (turn.state !== "drafted") throw new GameError("The order is committed. It cannot be withdrawn now.", 409);
    move(turn, "situation");
    turn.draft = undefined;
    store.saveTurn(turn);
    return state();
  }

  function commit(revision: number): void {
    if (busy) throw new GameError("The last order is still being worked out.", 409);
    const turn = store.currentTurn();
    if (turn.state !== "drafted" || !turn.draft) throw new GameError("There is no read-back to commit.", 409);
    if (turn.draft.revision !== revision) throw new GameError("The order has changed since that read-back. Read the new one and commit again.", 409);
    checkBudget();
    move(turn, "committed");
    turn.order = { revision, rawText: turn.draft.rawText, readBack: turn.draft.readBack, confirmedAt: store.world().now };
    turn.error = undefined;
    store.saveTurn(turn);
    void run();
  }

  function retry(): void {
    if (busy) throw new GameError("It is already being worked out.", 409);
    const turn = store.currentTurn();
    if (!["committed", "planned", "rolled"].includes(turn.state)) throw new GameError("There is nothing to retry.", 409);
    turn.error = undefined;
    store.saveTurn(turn);
    // Retrying is the player's decision to spend more on this turn.
    turnSpend.set(turn.seq, 0);
    void run();
  }

  /** Questions asked while a turn was being worked out belong to the stored turn; keep them when saving. */
  function keepQuestions(turn: Turn): void {
    const stored = store.currentTurn();
    if (stored.seq === turn.seq) turn.qa = stored.qa;
  }

  /** Carries a committed turn forward from whatever stage was last saved. Safe to call again after a failure. */
  async function run(): Promise<void> {
    if (busy) return;
    busy = true;
    let stage = "referee";
    try {
      let turn = store.currentTurn();
      if (!turn.order) throw new GameError("No committed order.", 500);
      const order = turn.order;

      if (turn.state === "committed") {
        stage = "referee";
        emit({ type: "stage", label: "Weighing the order against what is really out there" });
        const world = store.world();
        const recent = store
          .turns()
          .filter((t) => t.seq < turn.seq && t.order && t.plan && t.rolls)
          .slice(-3)
          .map((t) => ({ seq: t.seq, order: t.order!.readBack.restated, reasoning: t.plan!.reasoning, rolls: t.rolls! }));
        let rejected: string[] | undefined;
        let plan;
        const memory = pack(ALL, buildPlayerView(world), turn.situation, order.rawText);
        for (let attempt = 0; attempt < 3; attempt++) {
          plan = record("referee", turn.seq, await gm().referee({ world, situation: turn.situation, order, recent, rejected, memory }));
          rejected = validatePlan(world, plan, order);
          checkTurnBudget(turn.seq);
          if (rejected.length === 0) break;
          plan = undefined;
        }
        if (!plan) {
          // The faults can name hidden things, so they go to the hidden log, never to the player.
          deps.hiddenLog?.(`turn ${turn.seq}: referee plan refused three times: ${rejected!.join(" | ")}`);
          throw Object.assign(new Error("The referee's ruling broke the rules of the game three times and was refused. Nothing has been rolled. Try again, or choose another model for the referee in Settings."), { retryable: true });
        }
        keepQuestions(turn);
        move(turn, "planned");
        turn.plan = plan;
        turn.seed = deps.seed ? deps.seed() : randomInt(1, 2 ** 31 - 1);
        store.saveTurn(turn);
      }

      if (turn.state === "planned") {
        stage = "dice";
        emit({ type: "stage", label: "Throwing the dice" });
        const world = store.world();
        const res = resolveTurn(world, order, turn.plan!, turn.seed!);
        move(turn, "rolled");
        turn.rolls = res.rolls;
        turn.digest = res.digest;
        // Both records of the turn go on the shelf, written by code: his, and the referee's.
        // They are filed first and under fixed ids, so a failure before the commit only means the
        // same entries are written again when the turn is re-run from its saved seed.
        const filed = chronicleEntries(turn, world, res, undefined, new Date().toISOString());
        store.addMemory(filed.player);
        store.addMemory(filed.hidden);
        keepQuestions(turn);
        store.commitResolution({ expectedVersion: world.version, world: res.world, turn, events: res.events });
        try {
          store.backup(`turn-${turn.seq}`);
        } catch {
          /* a failed backup must not stop play */
        }
        turn = store.currentTurn();
      }

      if (turn.state === "rolled") {
        stage = "narrator";
        emit({ type: "rolls", rolls: publicRolls(turn.rolls!), digest: turn.digest! });
        emit({ type: "stage", label: "Writing the report" });
        const view = buildPlayerView(store.world());
        let sent = "";
        const onScene = (soFar: string) => {
          // The narrator hands over the whole scene so far; the screen wants only what is new.
          if (soFar.startsWith(sent)) {
            const add = soFar.slice(sent.length);
            if (add && leaks(soFar).length === 0) {
              emit({ type: "scene_delta", text: add });
              sent = soFar;
            }
          }
        };
        let situation: Situation | undefined;
        let rejected: string[] | undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
          const s = record("narrator", turn.seq, await gm().narrate({ view, previous: turn.situation, order, digest: turn.digest!, rejected, memory: pack(PLAYER, view, turn.situation, order.rawText) }, attempt === 0 ? onScene : undefined));
          const hit = leaks(JSON.stringify(s));
          if (hit.length === 0) {
            situation = s;
            break;
          }
          rejected = ["The report stated things the character cannot know. Write only from the view and the digest."];
        }
        if (!situation) throw Object.assign(new Error(`The report twice mentioned things ${who()} cannot know and was thrown away.`), { retryable: true });
        keepQuestions(turn);
        store.openNextTurn({ finished: turn, situation });
        afterTurn(turn);
      }
      busy = false;
      emit({ type: "state", state: state() });
    } catch (e) {
      busy = false;
      const err = e as { message?: string; retryable?: boolean; stage?: string };
      const message = err.message ?? "Something went wrong.";
      // A stopped turn can always be tried again: the cause may be a key or model fixed in Settings.
      const retryable = true;
      const hint = err.retryable === false ? " Check the key and model in Settings, then retry." : "";
      try {
        const turn = store.currentTurn();
        turn.error = { stage: err.stage ?? stage, message: message + hint, retryable };
        store.saveTurn(turn);
      } catch {
        /* keep the original error */
      }
      emit({ type: "error", stage: err.stage ?? stage, message: message + hint, retryable });
    }
  }

  /** After a restart: a turn caught between Commit and the report carries on by itself. */
  function resume(): void {
    const turn = store.currentTurn();
    if (["committed", "planned", "rolled"].includes(turn.state) && !turn.error) void run();
  }

  function journal() {
    const cur = store.currentTurn();
    return {
      turns: store
        .turns()
        .filter((t) => t.seq < cur.seq)
        .map((t) => ({ ...toPublicTurn(t), publicRolls: t.rolls ? publicRolls(t.rolls) : undefined })),
    };
  }

  return { state, ask, draft, cancel, commit, retry, resume, journal, settingsPublic, notes, openNote, chronicle, settled: () => background, isBusy: () => busy, idle: async () => { while (busy) await new Promise((r) => setTimeout(r, 10)); } };
}
