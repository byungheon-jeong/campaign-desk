import { describe, expect, it } from "vitest";
import { ReadBack, RefereePlan, Settings, Situation, type Effect } from "@desk/contracts";
import { createFakeGameMaster, createGameMaster, DEFAULT_SETTINGS } from "../src/index.js";
import { optionKeysIn } from "../src/fake.js";
import { askSchema } from "../src/player/ask.js";
import { revealSchema } from "../src/truth/reveal.js";
import { digest, HIDDEN_A, makeWorld, order, situation, view } from "./fixtures.js";

const world = makeWorld(HIDDEN_A);

function idsIn(effects: Effect[]): { units: string[]; places: string[]; people: string[]; routes: string[] } {
  const out = { units: [] as string[], places: [] as string[], people: [] as string[], routes: [] as string[] };
  for (const e of effects) {
    const any = e as Record<string, unknown>;
    for (const k of ["unitId", "fromUnitId", "intoUnitId"]) if (typeof any[k] === "string") out.units.push(any[k] as string);
    for (const k of ["toPlaceId", "placeId"]) if (typeof any[k] === "string") out.places.push(any[k] as string);
    if (typeof any.personId === "string") out.people.push(any.personId);
    if (typeof any.routeId === "string") out.routes.push(any.routeId);
    const subject = any.subject as { kind: string; id?: string } | undefined;
    if (subject?.id) (subject.kind === "unit" ? out.units : subject.kind === "place" ? out.places : subject.kind === "person" ? out.people : out.routes).push(subject.id);
  }
  return out;
}

describe("the placeholder game master", () => {
  const gm = createFakeGameMaster();

  it("reads an order back, echoing it, in the contract's shape", async () => {
    const r = await gm.interpret({ view, situation, orderText: "Hide the guns and wait for dark" });
    expect(ReadBack.parse(r.value)).toEqual(r.value);
    expect(r.value.restated).toContain("Hide the guns and wait for dark");
    expect(r.value.restated).toContain("Placeholder");
    expect(r.model.provider).toBe("fake");
    expect(r.usage.costUsd).toBe(0);
  });

  it("reads option letters as the options they name", async () => {
    expect(optionKeysIn("A and C", situation.options)).toEqual(["A", "C"]);
    expect(optionKeysIn("B first, then E", situation.options)).toEqual(["B", "E"]);
    expect(optionKeysIn("A patrol goes north", situation.options)).toEqual([]);
    const r = await gm.interpret({ view, situation, orderText: "B first, then E" });
    expect(r.value.tasks.map((t) => t.what)).toEqual([expect.stringContaining("Surround the patrol"), expect.stringContaining("Riflemen cross first")]);
  });

  it("plans two or three checks using only ids that exist in the world it is given", async () => {
    const r = await gm.referee({ world, situation, order, recent: [] });
    const plan = RefereePlan.parse(r.value);
    expect(plan).toEqual(r.value);
    expect(plan.checks.length).toBeGreaterThanOrEqual(2);
    expect(plan.checks.length).toBeLessThanOrEqual(3);
    const effects = [...plan.always, ...plan.checks.flatMap((c) => [...c.onPass, ...c.onFail])];
    expect(effects.some((e) => e.type === "observe")).toBe(true);
    expect(effects.some((e) => ["move_unit", "move_player", "apply_loss", "detach", "merge"].includes(e.type))).toBe(false);
    const ids = idsIn(effects);
    for (const u of ids.units) expect(world.units.map((x) => x.id)).toContain(u);
    for (const p of ids.places) expect(world.places.map((x) => x.id)).toContain(p);
    for (const c of plan.checks) if (c.onlyIf) expect(plan.checks.map((x) => x.id)).toContain(c.onlyIf.checkId);
    // Sealed checks tell the character nothing.
    for (const c of plan.checks.filter((c) => c.visibility === "sealed")) {
      expect([...c.onPass, ...c.onFail].some((e) => e.type === "observe")).toBe(false);
      expect(c.passLine).toBeUndefined();
    }
    // The placeholder never repeats hidden text.
    expect(JSON.stringify(plan)).not.toContain("ZEBRA");
  });

  it("copes with a world that has only the player's own unit", async () => {
    const bare = { ...world, units: world.units.filter((u) => u.playerCommand) };
    const r = await gm.referee({ world: bare, situation, order, recent: [] });
    expect(RefereePlan.parse(r.value).checks).toHaveLength(3);
  });

  it("narrates a situation with five options and streams the scene", async () => {
    const seen: string[] = [];
    const r = await gm.narrate({ view, previous: situation, order, digest }, (t) => seen.push(t));
    expect(Situation.parse(r.value)).toEqual(r.value);
    expect(r.value.options.map((o) => o.key)).toEqual(["A", "B", "C", "D", "E"]);
    expect(r.value.headline).toContain("Placeholder");
    expect(r.value.scene).toContain("The patrol surrendered: 78 prisoners.");
    expect(seen.at(-1)).toBe(r.value.scene);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.startsWith(seen[i - 1]!)).toBe(true);
  });

  it("answers questions in the contract's shape, labelled as placeholder", async () => {
    const a = await gm.ask({ view, situation, question: "Where is Reynier?", history: [] });
    expect(askSchema.parse(a.value)).toEqual(a.value);
    expect(a.value.answer).toContain("Placeholder");
    const v = await gm.reveal({ world, situation, question: "What does Reynier intend?" });
    expect(revealSchema.parse(v.value)).toEqual(v.value);
    expect(v.value.answer).not.toContain("ZEBRA");
  });

  it("is deterministic", async () => {
    const a = await gm.narrate({ view, previous: situation, order, digest });
    const b = await createFakeGameMaster().narrate({ view, previous: situation, order, digest });
    expect(a).toEqual(b);
    expect(await gm.referee({ world, situation, order, recent: [] })).toEqual(await gm.referee({ world, situation, order, recent: [] }));
  });

  it("stands in for any role set to the fake provider, with no key", async () => {
    const fake = { provider: "fake" as const, model: "placeholder" };
    const gmReal = createGameMaster({ settings: { ...DEFAULT_SETTINGS, roles: { interpreter: fake, referee: fake, narrator: fake, ask: fake, reveal: fake } }, getKey: () => undefined });
    expect((await gmReal.interpret({ view, situation, orderText: "A" })).value.restated).toContain("Placeholder");
    expect((await gmReal.referee({ world, situation, order, recent: [] })).value.checks).toHaveLength(3);
  });
});

describe("DEFAULT_SETTINGS", () => {
  it("matches the contract and the agreed defaults", () => {
    expect(Settings.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.roles.referee).toEqual({ provider: "anthropic", model: "claude-opus-5-6" });
    for (const role of ["interpreter", "narrator", "ask", "reveal"] as const) expect(DEFAULT_SETTINGS.roles[role]).toEqual({ provider: "anthropic", model: "claude-sonnet-5-6" });
    expect(DEFAULT_SETTINGS.budget).toEqual({ perTurnUsd: 1, perMonthUsd: 60 });
  });
});
