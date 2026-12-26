/**
 * The turn pipeline. This is the only place where the engine, the store and the game master meet.
 *
 * Order of events, enforced here and by the engine's state machine:
 *   situation → drafted → committed → planned → rolled → narrated
 * No dice exist before "committed". Dice and the new world are saved before any narration,
 * so a failure or a restart resumes from the last saved stage and never rolls again.
 */
import { randomInt, randomUUID } from "node:crypto";
import type { AskMode, GameMaster, PlayerDigest, ProviderId, PublicRolls, QAEntry, RoleName, ServerEvent, Settings, SettingsPublic, Situation, StateResponse, Store, Turn, AgentResult } from "@desk/contracts";
import { buildPlayerView, canTransition, leakCheck, publicRolls, resolveTurn, toPublicTurn, validatePlan } from "@desk/engine";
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

  /** Words that would give away hidden truth. Player-facing model text is checked before it is shown. */
  function leaks(text: string): string[] {
    return leakCheck(store.world(), text);
  }

  async function ask(question: string, mode: "auto" | "reveal"): Promise<{ entry: QAEntry }> {
    const q = question.trim();
    if (!q) throw new GameError("Ask a question first.");
    checkBudget();
    const turn = store.currentTurn();
    const world = store.world();
    let answer: string;
    let entryMode: AskMode;
    let suggestOutside = false;
    if (mode === "reveal") {
      answer = record("reveal", turn.seq, await gm().reveal({ world, situation: turn.situation, question: q })).answer;
      entryMode = "reveal";
    } else {
      const view = buildPlayerView(world);
      const history = turn.qa.filter((e) => e.mode !== "reveal");
      let r = record("ask", turn.seq, await gm().ask({ view, situation: turn.situation, question: q, history }));
      if (leaks(r.answer).length) r = record("ask", turn.seq, await gm().ask({ view, situation: turn.situation, question: q, history }));
      if (leaks(r.answer).length) {
        r = { mode: "charles", answer: "Charles cannot answer that from what he knows. You can step outside the story for the hidden truth.", suggestOutside: true };
      }
      answer = r.answer;
      entryMode = r.mode;
      suggestOutside = r.suggestOutside;
    }
    const entry: QAEntry = { id: randomUUID(), at: new Date().toISOString(), question: q, mode: entryMode, answer, suggestOutside };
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
      const readBack = record("interpreter", turn.seq, await gm().interpret({ view, situation: turn.situation, orderText: raw, previous: turn.draft?.readBack }));
      const hit = leaks(JSON.stringify(readBack));
      if (hit.length) throw new GameError("The read-back mentioned something Charles cannot know, so it was thrown away. Try again.", 502);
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
        for (let attempt = 0; attempt < 3; attempt++) {
          plan = record("referee", turn.seq, await gm().referee({ world, situation: turn.situation, order, recent, rejected }));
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
          const s = record("narrator", turn.seq, await gm().narrate({ view, previous: turn.situation, order, digest: turn.digest!, rejected }, attempt === 0 ? onScene : undefined));
          const hit = leaks(JSON.stringify(s));
          if (hit.length === 0) {
            situation = s;
            break;
          }
          rejected = ["The report stated things Charles cannot know. Write only from the view and the digest."];
        }
        if (!situation) throw Object.assign(new Error("The report twice mentioned things Charles cannot know and was thrown away."), { retryable: true });
        store.openNextTurn({ finished: turn, situation });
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

  return { state, ask, draft, cancel, commit, retry, resume, journal, settingsPublic, isBusy: () => busy, idle: async () => { while (busy) await new Promise((r) => setTimeout(r, 10)); } };
}
