import { RefereePlan } from "@desk/contracts";
import type { Check, ConfirmedOrder, Effect, World } from "@desk/contracts";
import { applyEffect, setFact } from "./effects.ts";
import { makeCtx } from "./context.ts";
import { markerFault, stringsIn } from "./leak.ts";
import { buildPlayerView } from "./view.ts";

export const MAX_CHECKS = 5;
export const MAX_RESEARCH_REQUESTS = 3;

type Outcome = "pass" | "fail" | "skip";

/** The player's character as the campaign names him, for messages to the referee. Nothing here knows any campaign. */
function heroName(w: World): string {
  return w.people.find((p) => p.id === w.player.personId)?.name.trim() || "the player's character";
}

const sealedAdvice = (hero: string) =>
  `a sealed check must not carry anything ${hero} would see, or its result is given away. Keep the hidden event in the sealed check, and add an open check with onlyIf on it for whether his side notices; put what he sees there`;

/** Why the character would see this effect at once, judged against the world as it stands when the effect is applied. */
function seenByPlayer(w: World, e: Effect): string | undefined {
  const here = w.player.placeId;
  const hero = heroName(w);
  const own = (id: string) => {
    const u = w.units.find((x) => x.id === id);
    return u !== undefined && u.playerCommand === true && u.placeId === here ? u : undefined;
  };
  switch (e.type) {
    case "observe":
      return `an observation is something ${hero} learns`;
    case "lose_track":
      return `losing track is something ${hero} knows`;
    case "reveal_place":
    case "reveal_route":
      return `it changes ${hero}'s map`;
    case "set_intent":
      return `${hero} is told his new intent`;
    case "move_player":
      return `${hero} knows where he himself goes`;
    case "update_theatre_force":
    case "set_theatre_place":
    case "update_strategic":
    case "note_divergence":
      return `the operational and strategic sheets are shown to ${hero}`;
    case "send_letter":
      return e.to === w.player.personId ? `the letter is addressed to ${hero}` : undefined;
    case "apply_loss": {
      const u = own(e.unitId);
      return u ? `${u.name} is under ${hero}'s eye` : undefined;
    }
    case "move_unit": {
      const u = own(e.unitId);
      if (u) return `${u.name} is under ${hero}'s eye`;
      const moving = w.units.find((x) => x.id === e.unitId);
      return moving?.playerCommand === true && e.toPlaceId === here ? `${moving.name} would arrive where ${hero} is` : undefined;
    }
    case "set_unit": {
      const u = own(e.unitId);
      const visible = e.posture !== undefined || e.fatigue !== undefined || e.ammoPct !== undefined || e.foodDays !== undefined || e.positionNote !== undefined;
      return u && visible ? `${u.name} is under ${hero}'s eye` : undefined;
    }
    case "detach": {
      const u = own(e.fromUnitId);
      if (u) return `${u.name} is under ${hero}'s eye`;
      const parent = w.units.find((x) => x.id === e.fromUnitId);
      return parent?.playerCommand === true && e.toPlaceId === here ? `the detachment would arrive where ${hero} is` : undefined;
    }
    case "merge": {
      const u = own(e.unitId) ?? own(e.intoUnitId);
      return u ? `${u.name} is under ${hero}'s eye` : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Tests a referee's plan against the world before any dice exist. Empty list = acceptable.
 * Every combination of passes and fails is walked (at most 32), so an effect that would be
 * impossible in any outcome is caught now and not after the dice have been thrown.
 *
 * `order` is the confirmed order the plan answers. When given, a leak marker that repeats a
 * phrase of the order is refused, as one that repeats a phrase of the player's view always is.
 */
export function validatePlan(world: World, planIn: RefereePlan, order?: ConfirmedOrder): string[] {
  const errors: string[] = [];
  const add = (m: string) => {
    if (!errors.includes(m)) errors.push(m);
  };

  const rawChecks = (planIn as { checks?: unknown } | null | undefined)?.checks;
  if (Array.isArray(rawChecks) && rawChecks.length > MAX_CHECKS) add(`too many checks: ${rawChecks.length}, and the limit is ${MAX_CHECKS}`);
  // Research requests are never shown to the player, so they are not leak-checked; they must only be real questions.
  const rawRequests = (planIn as { researchRequests?: unknown } | null | undefined)?.researchRequests;
  if (Array.isArray(rawRequests)) {
    if (rawRequests.length > MAX_RESEARCH_REQUESTS) add(`too many researchRequests: ${rawRequests.length}, and the limit is ${MAX_RESEARCH_REQUESTS}`);
    rawRequests.forEach((r, i) => {
      if (typeof r === "string" && r.trim() === "") add(`researchRequests[${i}] is empty: ask a plain question or leave it out`);
    });
  }
  const parsed = RefereePlan.safeParse(planIn);
  if (!parsed.success) {
    for (const i of parsed.error.issues) add(`plan is malformed at ${i.path.join(".") || "(top)"}: ${i.message}`);
    return errors;
  }
  const plan = parsed.data;

  const lists: Array<{ where: string; effects: Effect[] }> = [{ where: "always", effects: plan.always }];
  for (const c of plan.checks) {
    lists.push({ where: `check "${c.id}" onPass`, effects: c.onPass });
    lists.push({ where: `check "${c.id}" onFail`, effects: c.onFail });
  }

  /* leak markers: phrases only, and never a phrase the player can already read */
  const newMarkers: Array<{ where: string; factId?: string; marker: string }> = [];
  plan.fixFacts.forEach((f, i) => {
    for (const marker of f.leakMarkers) newMarkers.push({ where: `fixFacts[${i}]`, ...(f.factId !== undefined ? { factId: f.factId } : {}), marker });
  });
  for (const l of lists) {
    l.effects.forEach((e, i) => {
      if (e.type === "set_fact") for (const marker of e.leakMarkers) newMarkers.push({ where: `${l.where}[${i}] (set_fact)`, ...(e.factId !== undefined ? { factId: e.factId } : {}), marker });
    });
  }
  if (newMarkers.length) {
    const viewText = stringsIn(buildPlayerView(world)).join("\n").toLowerCase();
    const orderText = order ? stringsIn([order.rawText, order.readBack]).join("\n").toLowerCase() : "";
    for (const m of newMarkers) {
      const fault = markerFault(m.marker);
      const low = m.marker.trim().toLowerCase();
      if (fault) add(`${m.where}: leak marker "${m.marker}" is too short: ${fault}`);
      else if (viewText.includes(low)) add(`${m.where}: leak marker "${m.marker}" already appears in what ${heroName(world)} knows, so honest text would be refused; choose a phrase that only the hidden fact would use`);
      else if (orderText.includes(low)) add(`${m.where}: leak marker "${m.marker}" already appears in the player's order, so honest text would be refused; choose a phrase that only the hidden fact would use`);
    }
  }

  /* guarded phrases: those of facts he has not learned, and those this plan adds */
  const guards: Array<{ factId?: string; marker: string }> = [];
  for (const f of world.facts) {
    if (f.learnedAt !== undefined) continue;
    for (const marker of f.leakMarkers ?? []) guards.push({ factId: f.id, marker });
  }
  for (const m of newMarkers) {
    const existing = m.factId !== undefined ? world.facts.find((f) => f.id === m.factId) : undefined;
    if (existing?.learnedAt !== undefined) continue;
    guards.push({ ...(m.factId !== undefined ? { factId: m.factId } : {}), marker: m.marker });
  }
  /** Guarded phrases found in a text, leaving out those of the one fact the text is allowed to tell. */
  const leaks = (text: string, tellsFactId?: string): string[] => {
    const t = text.toLowerCase();
    const found: string[] = [];
    for (const g of guards) {
      if (g.marker.trim() === "" || (tellsFactId !== undefined && g.factId === tellsFactId)) continue;
      if (t.includes(g.marker.toLowerCase()) && !found.includes(g.marker)) found.push(g.marker);
    }
    return found;
  };

  if (plan.stopsBecause.trim() === "") add("stopsBecause is empty: say what now needs the character's decision");
  for (const m of leaks(plan.stopsBecause)) add(`stopsBecause gives away something hidden ("${m}")`);

  const seen = new Set<string>();
  plan.checks.forEach((c, i) => {
    if (seen.has(c.id)) add(`check id "${c.id}" is used twice`);
    if (c.onlyIf) {
      const at = plan.checks.findIndex((x) => x.id === c.onlyIf!.checkId);
      if (at === -1) add(`check "${c.id}" depends on check "${c.onlyIf.checkId}", which does not exist`);
      else if (at >= i) add(`check "${c.id}" depends on check "${c.onlyIf.checkId}", which does not come before it`);
    }
    seen.add(c.id);
    if (c.visibility === "open") {
      if (!c.passLine || c.passLine.trim() === "") add(`open check "${c.id}" has no passLine`);
      if (!c.failLine || c.failLine.trim() === "") add(`open check "${c.id}" has no failLine`);
      for (const m of leaks(c.name)) add(`open check "${c.id}": its name gives away something hidden ("${m}")`);
      for (const m of leaks(c.passLine ?? "")) add(`open check "${c.id}": passLine gives away something hidden ("${m}")`);
      for (const m of leaks(c.failLine ?? "")) add(`open check "${c.id}": failLine gives away something hidden ("${m}")`);
      // The player is shown each factor's label beside the odds.
      c.factors.forEach((f, j) => {
        for (const m of leaks(f.label)) add(`open check "${c.id}": the label of factor ${j + 1} gives away something hidden ("${m}"); the player sees an open check's factor labels`);
      });
    }
  });

  /* text the player will read, wherever it sits in the plan */
  for (const l of lists) {
    l.effects.forEach((e, i) => {
      const at = `${l.where}[${i}] (${e.type})`;
      if (e.type === "lose_track") for (const m of leaks(e.statement)) add(`${at}: the statement gives away something hidden ("${m}")`);
      if (e.type === "observe") {
        const tells = e.subject.kind === "matter" ? e.subject.id : undefined;
        for (const m of leaks(`${e.statement}\n${e.source}`, tells)) {
          add(`${at}: the statement or source contains the guarded phrase "${m}". If ${heroName(world)} is really learning that hidden fact here, make the subject {"kind":"matter","id":"<the fact's id>"}; otherwise reword it`);
        }
      }
      if (e.type === "update_theatre_force" || e.type === "set_theatre_place" || e.type === "update_strategic" || e.type === "note_divergence") {
        // Every word of these goes on a sheet the player reads.
        for (const m of leaks(stringsIn(e).join("\n"))) add(`${at}: the wider pictures are shown to ${heroName(world)}, and this gives away something hidden ("${m}")`);
      }
      if (e.type === "send_letter" && e.to === world.player.personId) {
        for (const m of leaks(e.summary)) add(`${at}: the summary of a letter to ${heroName(world)} gives away something hidden ("${m}")`);
        for (const m of leaks(e.body)) add(`${at}: the body of a letter to ${heroName(world)} gives away something hidden ("${m}")`);
      }
    });
  }

  /* walk every outcome */
  const sealedLists = new Set<string>();
  for (const c of plan.checks) {
    if (c.visibility !== "sealed") continue;
    sealedLists.add(`check "${c.id}" onPass`);
    sealedLists.add(`check "${c.id}" onFail`);
  }
  const run = (outcomes: Outcome[]) => {
    const w = structuredClone(world);
    const ctx = makeCtx(w, plan.elapsedMinutes);
    for (const f of plan.fixFacts) setFact(w, ctx, f);
    const apply = (effects: Effect[], where: string) => {
      const sealed = sealedLists.has(where);
      effects.forEach((e, i) => {
        const why = sealed ? seenByPlayer(w, e) : undefined;
        const linesBefore = ctx.lines.length;
        const faults = applyEffect(w, e, ctx);
        for (const msg of faults) add(`${where}[${i}] (${e.type}): ${msg}`);
        if (!sealed || faults.length) return;
        if (why !== undefined) add(`${where}[${i}] (${e.type}): ${why}, and ${sealedAdvice(heroName(w))}`);
        else if (ctx.lines.length > linesBefore) add(`${where}[${i}] (${e.type}): ${heroName(w)} would see this happen, and ${sealedAdvice(heroName(w))}`);
      });
    };
    apply(plan.always, "always");
    plan.checks.forEach((c, i) => {
      const o = outcomes[i];
      if (o === "pass") apply(c.onPass, `check "${c.id}" onPass`);
      else if (o === "fail") apply(c.onFail, `check "${c.id}" onFail`);
    });
    // move_player with a unitId only says which unit he is with. That unit must really end up beside him.
    if (ctx.playerWith !== undefined) {
      const u = w.units.find((x) => x.id === ctx.playerWith);
      const place = (id: string) => w.places.find((p) => p.id === id)?.name ?? id;
      if (u && u.placeId !== w.player.placeId) {
        add(`move_player says ${heroName(w)} goes to ${place(w.player.placeId)} with ${u.name}, but that unit ends at ${place(u.placeId)}. move_player moves no unit: add a move_unit for it in "always" or in the same effect list, or leave out unitId`);
      }
    }
  };
  const checks: Check[] = plan.checks.slice(0, MAX_CHECKS);
  const walk = (i: number, outcomes: Outcome[]) => {
    if (i === checks.length) return run(outcomes);
    const c = checks[i]!;
    if (c.onlyIf) {
      const at = checks.findIndex((x) => x.id === c.onlyIf!.checkId);
      if (at >= 0 && at < i && outcomes[at] !== c.onlyIf.result) return walk(i + 1, [...outcomes, "skip"]);
    }
    walk(i + 1, [...outcomes, "pass"]);
    walk(i + 1, [...outcomes, "fail"]);
  };
  walk(0, []);

  return errors;
}
