import { RefereePlan } from "@desk/contracts";
import type { Belief, Check, ConfirmedOrder, Effect, PlayerDigest, PublicRolls, Resolution, Roll, World } from "@desk/contracts";
import { applyEffect, setFact } from "./effects.ts";
import { makeCtx } from "./context.ts";
import { leakCheck } from "./leak.ts";
import { validatePlan } from "./validate.ts";
import { elapsedText } from "./time.ts";
import { RETURN_PREFIX, RETURN_SOURCE, formatReturn, parseReturn, snapshotOf, sumMen } from "./returns.ts";

/** Base plus factors, held between 5 and 95: nothing is ever certain. */
export function oddsFor(check: Check): number {
  const sum = check.base + check.factors.reduce((n, f) => n + f.mod, 0);
  return Math.max(5, Math.min(95, Math.round(sum)));
}

/** What the player may see of the dice: open rolls that were thrown, and how many were sealed. */
export function publicRolls(rolls: Roll[]): PublicRolls {
  return {
    open: rolls
      .filter((r) => r.visibility === "open" && !r.skipped)
      .map((r) => ({
        checkId: r.checkId,
        name: r.name,
        odds: r.odds,
        factors: r.factors.map((f) => ({ label: f.label, mod: f.mod })),
        roll: r.roll,
        pass: r.pass,
        ...(r.line !== undefined ? { line: r.line } : {}),
      })),
    // Counted whether thrown or not, so the count says nothing about how hidden matters went.
    sealedCount: rolls.filter((r) => r.visibility === "sealed").length,
  };
}

/** Small seeded generator (mulberry32). Same seed, same dice. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveTurn(worldIn: World, order: ConfirmedOrder, planIn: RefereePlan, seed: number): Resolution {
  const problems = validatePlan(worldIn, planIn);
  if (problems.length) throw new Error(`The plan was not validated and cannot be resolved: ${problems.join("; ")}`);
  const plan = RefereePlan.parse(planIn);
  const w = structuredClone(worldIn);
  const ctx = makeCtx(w, plan.elapsedMinutes);
  const rng = mulberry32(seed);

  ctx.events.push({ type: "turn_started", payload: { from: ctx.from, to: ctx.to, elapsedMinutes: plan.elapsedMinutes, orderRevision: order.revision, seed } });

  const apply = (effects: Effect[], where: string) => {
    effects.forEach((e, i) => {
      const errs = applyEffect(w, e, ctx);
      if (errs.length) throw new Error(`${where}[${i}] (${e.type}): ${errs.join("; ")}`);
    });
  };

  // Hidden truth is fixed first, so no result can be invented after the dice.
  for (const f of plan.fixFacts) setFact(w, ctx, f);
  apply(plan.always, "always");

  const rolls: Roll[] = [];
  for (const c of plan.checks) {
    const odds = oddsFor(c);
    // Every check draws its die, thrown or not, so one check's dice never depend on another's result.
    const die = 1 + Math.floor(rng() * 100);
    const factors = c.factors.map((f) => ({ label: f.label, mod: f.mod }));
    let skipped = false;
    if (c.onlyIf) {
      const dep = rolls.find((r) => r.checkId === c.onlyIf!.checkId);
      skipped = !dep || dep.skipped || dep.pass !== (c.onlyIf.result === "pass");
    }
    if (skipped) {
      const roll: Roll = { checkId: c.id, name: c.name, visibility: c.visibility, odds, factors, roll: 0, pass: false, skipped: true };
      rolls.push(roll);
      ctx.events.push({ type: "roll_skipped", payload: roll });
      continue;
    }
    const pass = die <= odds;
    const line = c.visibility === "open" ? (pass ? c.passLine : c.failLine) : undefined;
    const roll: Roll = { checkId: c.id, name: c.name, visibility: c.visibility, odds, factors, roll: die, pass, skipped: false, ...(line !== undefined ? { line } : {}) };
    rolls.push(roll);
    ctx.events.push({ type: "roll", payload: roll });
    apply(pass ? c.onPass : c.onFail, `check "${c.id}" ${pass ? "onPass" : "onFail"}`);
  }

  /* which unit he is with: only one that stands where he stands */
  if (w.player.unitId !== undefined && w.units.find((u) => u.id === w.player.unitId)?.placeId !== w.player.placeId) {
    ctx.events.push({ type: "player_left_unit", payload: { unitId: w.player.unitId } });
    delete w.player.unitId;
  }

  /* the clock */
  w.now = ctx.to;
  ctx.events.push({ type: "clock_advanced", payload: { from: ctx.from, to: ctx.to } });

  /* the post */
  for (const l of w.letters) {
    if (l.status !== "in_transit" || l.dueAt > ctx.to) continue;
    l.status = "arrived";
    l.arrivedAt = l.dueAt;
    ctx.events.push({ type: "letter_arrived", payload: { letterId: l.id, to: l.to, arrivedAt: l.arrivedAt } });
    if (l.to === w.player.personId) {
      const sender = w.people.find((p) => p.id === l.from);
      ctx.lines.push(`A letter arrives from ${sender && sender.knownToPlayer !== false ? sender.name : l.from}: ${l.summary}`);
    }
  }

  /* returns: what he last knew of his own units that are out of his sight */
  for (const u of w.units) {
    if (u.playerCommand !== true) continue;
    const live = w.beliefs.filter((b) => b.holder === w.player.personId && b.supersededBy === undefined && b.subject.kind === "unit" && b.subject.id === u.id && b.id.startsWith(RETURN_PREFIX));
    if (u.placeId === w.player.placeId) {
      for (const b of live) {
        b.supersededBy = `in-sight:${ctx.to}`;
        ctx.events.push({ type: "return_retired", payload: { beliefId: b.id, unitId: u.id } });
      }
      continue;
    }
    const k = ctx.known.get(u.id) ?? snapshotOf(u, ctx.to);
    const statement = formatReturn(u.name, k);
    if (live.some((b) => b.statement === statement && b.placeId === k.placeId && parseReturn(b))) continue;
    let id = `${RETURN_PREFIX}${u.id}:${ctx.to}`;
    while (w.beliefs.some((b) => b.id === id)) id += "'";
    for (const b of live) b.supersededBy = id;
    const total = sumMen(k.composition);
    const belief: Belief = {
      id,
      holder: w.player.personId,
      subject: { kind: "unit", id: u.id },
      statement,
      placeId: k.placeId,
      strength: { low: total, best: total, high: total },
      confidence: "probable",
      basis: "told",
      source: RETURN_SOURCE,
      observedAt: k.asOf,
      learnedAt: ctx.to,
      staleAfterHours: 6,
      state: "current",
    };
    w.beliefs.push(belief);
    ctx.events.push({ type: "return_filed", payload: { belief, superseded: live.map((b) => b.id) } });
  }

  /* the digest: only what he could observe, and nothing that names a hidden matter */
  const lines: string[] = [];
  for (const raw of ctx.lines) {
    let line = raw;
    if (leakCheck(w, line).length) line = line.replace(/ \([^()]*\)\.?$/, ".");
    if (leakCheck(w, line).length) {
      ctx.events.push({ type: "digest_line_withheld", payload: { line: raw } });
      continue;
    }
    if (!lines.includes(line)) lines.push(line);
  }
  const digest: PlayerDigest = {
    from: ctx.from,
    to: ctx.to,
    elapsedText: elapsedText(plan.elapsedMinutes),
    rolls: publicRolls(rolls),
    lines,
    stopsBecause: plan.stopsBecause,
  };

  return { world: w, rolls, digest, events: ctx.events };
}
