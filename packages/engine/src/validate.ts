import { RefereePlan } from "@desk/contracts";
import type { Check, Effect, World } from "@desk/contracts";
import { applyEffect, setFact } from "./effects.ts";
import { makeCtx } from "./context.ts";
import { leakCheck } from "./leak.ts";

export const MAX_CHECKS = 5;

type Outcome = "pass" | "fail" | "skip";

/**
 * Tests a referee's plan against the world before any dice exist. Empty list = acceptable.
 * Every combination of passes and fails is walked (at most 32), so an effect that would be
 * impossible in any outcome is caught now and not after the dice have been thrown.
 */
export function validatePlan(world: World, planIn: RefereePlan): string[] {
  const errors: string[] = [];
  const add = (m: string) => {
    if (!errors.includes(m)) errors.push(m);
  };

  const rawChecks = (planIn as { checks?: unknown } | null | undefined)?.checks;
  if (Array.isArray(rawChecks) && rawChecks.length > MAX_CHECKS) add(`too many checks: ${rawChecks.length}, and the limit is ${MAX_CHECKS}`);
  const parsed = RefereePlan.safeParse(planIn);
  if (!parsed.success) {
    for (const i of parsed.error.issues) add(`plan is malformed at ${i.path.join(".") || "(top)"}: ${i.message}`);
    return errors;
  }
  const plan = parsed.data;

  if (plan.stopsBecause.trim() === "") add("stopsBecause is empty: say what now needs the character's decision");
  for (const m of leakCheck(world, plan.stopsBecause)) add(`stopsBecause gives away something hidden ("${m}")`);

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
      for (const m of leakCheck(world, c.name)) add(`open check "${c.id}": its name gives away something hidden ("${m}")`);
      for (const m of leakCheck(world, c.passLine ?? "")) add(`open check "${c.id}": passLine gives away something hidden ("${m}")`);
      for (const m of leakCheck(world, c.failLine ?? "")) add(`open check "${c.id}": failLine gives away something hidden ("${m}")`);
    }
  });

  const scanLoseTrack = (effects: Effect[], where: string) => {
    effects.forEach((e, i) => {
      if (e.type === "lose_track") for (const m of leakCheck(world, e.statement)) add(`${where}[${i}] (lose_track): the statement gives away something hidden ("${m}")`);
    });
  };
  scanLoseTrack(plan.always, "always");
  for (const c of plan.checks) {
    scanLoseTrack(c.onPass, `check "${c.id}" onPass`);
    scanLoseTrack(c.onFail, `check "${c.id}" onFail`);
  }

  /* walk every outcome */
  const run = (outcomes: Outcome[]) => {
    const w = structuredClone(world);
    const ctx = makeCtx(w, plan.elapsedMinutes);
    for (const f of plan.fixFacts) setFact(w, ctx, f);
    const apply = (effects: Effect[], where: string) => {
      effects.forEach((e, i) => {
        for (const msg of applyEffect(w, e, ctx)) add(`${where}[${i}] (${e.type}): ${msg}`);
      });
    };
    apply(plan.always, "always");
    plan.checks.forEach((c, i) => {
      const o = outcomes[i];
      if (o === "pass") apply(c.onPass, `check "${c.id}" onPass`);
      else if (o === "fail") apply(c.onFail, `check "${c.id}" onFail`);
    });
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
