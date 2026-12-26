import type { Belief, Component, Confidence, Effect, GameTime, TheatreForce, Unit, World } from "@desk/contracts";
import { addMinutes } from "./time.ts";
import { RETURN_PREFIX, describeComposition, snapshotOf, sumGuns, sumMen, type Snapshot } from "./returns.ts";

export type EngineEvent = { type: string; payload: unknown };

/** Marching rates in miles an hour by day. Darkness halves them. */
export const RATE_FOOT = 2.5;
export const RATE_HORSE = 3.5;
export const RATE_GUNS = 2.5;
export const NIGHT_FACTOR = 0.5;
/**
 * Where no route joins two places the move is treated as cross-country in a straight line,
 * with one schematic map unit taken as about a quarter of a mile. The map is a sketch, not a survey,
 * so this is a rough floor on the distance, not a measurement.
 */
export const MILES_PER_SCHEMATIC_UNIT = 0.25;

export type Needs = { foot: boolean; horse: boolean; guns: boolean };

export type Ctx = {
  from: GameTime;
  to: GameTime;
  dayMinutes: number;
  nightMinutes: number;
  /** Where each unit stood when the turn began. Movement is judged from here. */
  origin: Map<string, string>;
  playerOrigin: string;
  /** Destination already ordered for a unit in this run of the turn. */
  moved: Map<string, string>;
  /** What the character last knew of each of his own units. */
  known: Map<string, Snapshot>;
  /** Set by a move_player that names a unit: the unit he is said to be with. Checked when the plan is tested. */
  playerWith?: string;
  events: EngineEvent[];
  /** Lines the character could observe. */
  lines: string[];
  counter: { n: number };
};

export function needsOf(comp: Component[]): Needs {
  const men = (arms: string[]) => comp.some((c) => c.men > 0 && arms.includes(c.arm));
  return { foot: men(["rifles", "infantry", "gunners", "mixed"]), horse: men(["horse", "lancers", "staff", "mixed"]), guns: comp.some((c) => (c.guns ?? 0) > 0) };
}

export function rateOf(n: Needs): number {
  if (n.guns) return RATE_GUNS;
  if (n.foot) return RATE_FOOT;
  return RATE_HORSE;
}

/** Shortest distance in miles over the routes. With `needs`, river crossings that refuse an arm are closed. */
export function shortestMiles(w: World, from: string, to: string, needs: Needs | null): number | undefined {
  const dist = new Map<string, number>([[from, 0]]);
  const done = new Set<string>();
  for (;;) {
    let cur: string | undefined;
    let best = Infinity;
    for (const [id, d] of dist) if (!done.has(id) && d < best) ((best = d), (cur = id));
    if (cur === undefined) return undefined;
    if (cur === to) return best;
    done.add(cur);
    for (const r of w.routes) {
      const next = r.from === cur ? r.to : r.to === cur ? r.from : undefined;
      if (next === undefined || done.has(next)) continue;
      if (needs && r.crossing) {
        if ((needs.foot && !r.crossing.foot) || (needs.horse && !r.crossing.horse) || (needs.guns && !r.crossing.guns)) continue;
      }
      const d = best + Math.max(0, r.miles);
      if (d < (dist.get(next) ?? Infinity)) dist.set(next, d);
    }
  }
}

function travelError(w: World, ctx: Ctx, who: string, from: string, to: string, needs: Needs): string | undefined {
  if (from === to) return undefined;
  const a = w.places.find((p) => p.id === from);
  const b = w.places.find((p) => p.id === to);
  if (!a || !b) return undefined; // unknown ids are reported elsewhere
  let miles: number;
  const any = shortestMiles(w, from, to, null);
  if (any === undefined) {
    const banks = [a.bank ?? "none", b.bank ?? "none"];
    if (banks.includes("east") && banks.includes("west")) return `${who} cannot go from ${a.name} to ${b.name}: they are on opposite banks and no route joins them`;
    miles = Math.hypot(a.x - b.x, a.y - b.y) * MILES_PER_SCHEMATIC_UNIT;
  } else {
    const allowed = shortestMiles(w, from, to, needs);
    if (allowed === undefined) {
      const blocked: string[] = [];
      const none: Needs = { foot: false, horse: false, guns: false };
      if (needs.guns && shortestMiles(w, from, to, { ...none, guns: true }) === undefined) blocked.push("guns");
      if (needs.horse && shortestMiles(w, from, to, { ...none, horse: true }) === undefined) blocked.push("horse");
      if (needs.foot && shortestMiles(w, from, to, { ...none, foot: true }) === undefined) blocked.push("foot");
      return `${who} cannot go from ${a.name} to ${b.name}: no crossing on the way will take its ${blocked.length ? blocked.join(" and ") : "whole force together"}`;
    }
    miles = allowed;
  }
  const rate = rateOf(needs);
  const reach = (rate * (ctx.dayMinutes + NIGHT_FACTOR * ctx.nightMinutes)) / 60;
  if (miles > reach + 1e-9) {
    return `${who} cannot cover ${miles.toFixed(1)} miles from ${a.name} to ${b.name} in the time allowed (at most ${reach.toFixed(1)} miles at ${rate} mph, halved in the dark)`;
  }
  return undefined;
}

const FATIGUE_WORD = ["fresh", "tiring", "tired", "spent"];

/**
 * Every digest line about the wider pictures (the operational and strategic sheets) starts with this,
 * so the record of a turn can set them apart from what the character saw on his own ground.
 */
export const WIDER_PREFIX = "The wider picture: ";
const NO_THEATRE = "this campaign has no operational sheet (the record shows none), so nothing on it can be changed";
const NO_STRATEGIC = "this campaign has no strategic sheet (the record shows none), so nothing on it can be changed";
const STANCE_WORD: Record<TheatreForce["stance"], string> = {
  advancing: "advancing", retreating: "retreating", besieging: "besieging", besieged: "besieged", holding: "holding its ground", garrison: "in garrison", forming: "forming", raiding: "raiding",
};
const CERTAINTY_WORD: Record<Confidence, string> = { certain: "certain", probable: "probable", guess: "a guess", rumour: "rumour only" };
const HELD_WORD = { allied: "held by his own side", french: "held by the enemy", neutral: "neutral", contested: "contested" } as const;

function armTotals(comp: Component[], arm: string) {
  let men = 0;
  let guns = 0;
  for (const c of comp) if (c.arm === arm) ((men += c.men), (guns += c.guns ?? 0));
  return { men, guns };
}

function take(comp: Component[], arm: string, men: number, guns: number) {
  for (const c of comp) {
    if (c.arm !== arm) continue;
    const m = Math.min(c.men, men);
    c.men -= m;
    men -= m;
    const g = Math.min(c.guns ?? 0, guns);
    c.guns = (c.guns ?? 0) - g;
    guns -= g;
  }
}

function addTo(comp: Component[], add: Component[]) {
  for (const a of add) {
    const c = comp.find((x) => x.arm === a.arm);
    if (c) ((c.men += a.men), (c.guns = (c.guns ?? 0) + (a.guns ?? 0)));
    else comp.push({ arm: a.arm, men: a.men, guns: a.guns ?? 0 });
  }
}

const prune = (comp: Component[]) => comp.filter((c) => c.men > 0 || (c.guns ?? 0) > 0);

function newBeliefId(w: World, ctx: Ctx): string {
  for (;;) {
    ctx.counter.n++;
    const id = `b:${ctx.to}:${ctx.counter.n}`;
    if (!w.beliefs.some((b) => b.id === id)) return id;
  }
}

/**
 * Marks a hidden fact as learned. This happens only when an observation says so, by naming the
 * fact as its subject ({ kind: "matter", id: <fact id> }). An observation that merely happens to
 * contain a guarded phrase of some fact teaches him nothing about it; the plan is refused instead.
 */
function learnFact(w: World, ctx: Ctx, factId: string) {
  const f = w.facts.find((x) => x.id === factId);
  if (!f || f.learnedAt !== undefined) return;
  f.learnedAt = ctx.to;
  ctx.events.push({ type: "fact_learned", payload: { factId: f.id, at: ctx.to } });
}

export function setFact(w: World, ctx: Ctx, f: { factId?: string; statement: string; leakMarkers?: string[] }) {
  const existing = f.factId !== undefined ? w.facts.find((x) => x.id === f.factId) : undefined;
  if (existing) {
    existing.statement = f.statement;
    existing.status = "fixed";
    existing.leakMarkers = [...new Set([...(existing.leakMarkers ?? []), ...(f.leakMarkers ?? [])])];
    ctx.events.push({ type: "fact_fixed", payload: { factId: existing.id, statement: f.statement, leakMarkers: existing.leakMarkers } });
    return;
  }
  let id = f.factId;
  if (id === undefined) {
    let n = w.facts.length;
    do id = `fact:${ctx.to}:${++n}`;
    while (w.facts.some((x) => x.id === id));
  }
  w.facts.push({ id, statement: f.statement, status: "fixed", leakMarkers: f.leakMarkers ?? [] });
  ctx.events.push({ type: "fact_added", payload: { factId: id, statement: f.statement, leakMarkers: f.leakMarkers ?? [] } });
}

/**
 * Applies one effect to `w` in place. Returns the reasons it cannot be applied; when that list
 * is not empty the world is left as it was. Used both to test a plan and to carry it out.
 */
export function applyEffect(w: World, e: Effect, ctx: Ctx): string[] {
  const unit = (id: string) => w.units.find((u) => u.id === id);
  const place = (id: string) => w.places.find((p) => p.id === id);
  const person = (id: string) => w.people.find((p) => p.id === id);
  const route = (id: string) => w.routes.find((r) => r.id === id);
  const here = () => w.player.placeId;
  const eye = (u: Unit) => u.playerCommand === true && u.placeId === here();
  /** Player-safe: a place he has not heard of is never named in a line he can read. */
  const pname = (id: string) => {
    const p = place(id);
    return p && p.knownToPlayer !== false ? p.name : "a place not on his map";
  };
  const errs: string[] = [];
  const need = (ok: unknown, msg: string) => {
    if (!ok) errs.push(msg);
  };

  switch (e.type) {
    case "move_unit": {
      const u = unit(e.unitId);
      need(u, `unknown unit "${e.unitId}"`);
      need(place(e.toPlaceId), `unknown place "${e.toPlaceId}"`);
      if (errs.length || !u) return errs;
      const already = ctx.moved.get(u.id);
      if (already !== undefined && already !== e.toPlaceId) return [`${u.name} is sent to two places at once (${pname(already)} and ${pname(e.toPlaceId)})`];
      const te = travelError(w, ctx, u.name, ctx.origin.get(u.id) ?? u.placeId, e.toPlaceId, needsOf(u.composition));
      if (te) return [te];
      const before = eye(u);
      const fromPlace = u.placeId;
      u.placeId = e.toPlaceId;
      if (e.posture) u.posture = e.posture;
      if (e.positionNote !== undefined) u.positionNote = e.positionNote;
      else if (fromPlace !== e.toPlaceId) delete u.positionNote;
      ctx.moved.set(u.id, e.toPlaceId);
      if (u.playerCommand && before) ctx.known.set(u.id, snapshotOf(u, ctx.to));
      if (fromPlace !== e.toPlaceId) {
        if (before && !eye(u)) ctx.lines.push(`${u.name} marches off for ${pname(e.toPlaceId)}.`);
        else if (!before && eye(u)) ctx.lines.push(`${u.name} comes in at ${pname(e.toPlaceId)}.`);
        else if (before) ctx.lines.push(`${u.name} moves to ${pname(e.toPlaceId)}.`);
      } else if (before && e.posture) ctx.lines.push(`${u.name} is now ${u.posture}.`);
      ctx.events.push({ type: "unit_moved", payload: { unitId: u.id, from: fromPlace, to: e.toPlaceId, posture: u.posture } });
      break;
    }
    case "detach": {
      const parent = unit(e.fromUnitId);
      need(parent, `unknown unit "${e.fromUnitId}"`);
      need(!unit(e.newUnitId), `unit "${e.newUnitId}" already exists`);
      need(place(e.toPlaceId), `unknown place "${e.toPlaceId}"`);
      if (e.commanderId !== undefined) {
        const c = person(e.commanderId);
        need(c, `unknown person "${e.commanderId}"`);
        if (c) need(c.status !== "dead", `${c.name} is dead and cannot take a command`);
      }
      need(sumMen(e.composition) + sumGuns(e.composition) > 0, `detachment "${e.name}" has no men and no guns`);
      if (errs.length || !parent) return errs;
      const want = new Map<string, { men: number; guns: number }>();
      for (const c of e.composition) {
        const t = want.get(c.arm) ?? { men: 0, guns: 0 };
        want.set(c.arm, { men: t.men + c.men, guns: t.guns + (c.guns ?? 0) });
      }
      for (const [arm, t] of want) {
        const have = armTotals(parent.composition, arm);
        if (t.men > have.men) errs.push(`"${e.name}" takes ${t.men} ${arm} from ${parent.name}, which has ${have.men}`);
        if (t.guns > have.guns) errs.push(`"${e.name}" takes ${t.guns} guns (${arm}) from ${parent.name}, which has ${have.guns} with that arm`);
      }
      if (errs.length) return errs;
      const comp = prune(e.composition.map((c) => ({ arm: c.arm, men: c.men, guns: c.guns ?? 0 })));
      const origin = ctx.origin.get(parent.id) ?? parent.placeId;
      const te = travelError(w, ctx, e.name, origin, e.toPlaceId, needsOf(comp));
      if (te) return [te];
      const parentSeen = eye(parent);
      for (const [arm, t] of want) take(parent.composition, arm, t.men, t.guns);
      parent.composition = prune(parent.composition);
      const nu: Unit = {
        id: e.newUnitId,
        name: e.name,
        side: parent.side,
        ...(e.commanderId !== undefined ? { commanderId: e.commanderId } : {}),
        playerCommand: parent.playerCommand ?? false,
        composition: comp,
        placeId: e.toPlaceId,
        posture: e.posture,
        fatigue: parent.fatigue ?? 0,
        ammoPct: parent.ammoPct ?? 100,
        foodDays: parent.foodDays ?? 3,
        believes: [],
      };
      w.units.push(nu);
      ctx.origin.set(nu.id, origin);
      ctx.moved.set(nu.id, e.toPlaceId);
      if (nu.playerCommand) {
        // He gave the order, so he knows what went and where it was sent.
        ctx.known.set(nu.id, snapshotOf(nu, ctx.to));
        const k = ctx.known.get(parent.id);
        if (parentSeen || !k) ctx.known.set(parent.id, snapshotOf(parent, ctx.to));
        else {
          for (const [arm, t] of want) take(k.composition, arm, t.men, t.guns);
          k.composition = prune(k.composition);
        }
        if (parentSeen || eye(nu)) ctx.lines.push(`${e.name} (${describeComposition(comp)}) is detached from ${parent.name}${e.toPlaceId !== parent.placeId ? ` for ${pname(e.toPlaceId)}` : ""}.`);
      }
      ctx.events.push({ type: "unit_detached", payload: { fromUnitId: parent.id, newUnitId: nu.id, name: nu.name, composition: comp, toPlaceId: e.toPlaceId, posture: e.posture, commanderId: e.commanderId } });
      break;
    }
    case "merge": {
      const u = unit(e.unitId);
      const into = unit(e.intoUnitId);
      need(u, `unknown unit "${e.unitId}"`);
      need(into, `unknown unit "${e.intoUnitId}"`);
      need(e.unitId !== e.intoUnitId, `a unit cannot merge into itself ("${e.unitId}")`);
      if (errs.length || !u || !into) return errs;
      if (u.side !== into.side) return [`${u.name} and ${into.name} are on different sides and cannot merge`];
      if (u.placeId !== into.placeId) return [`${u.name} must be at ${pname(into.placeId)} before it can join ${into.name}; move it first`];
      const seen = eye(u) || eye(into);
      addTo(into.composition, u.composition);
      w.units = w.units.filter((x) => x.id !== u.id);
      for (const p of w.people) if (p.unitId === u.id) p.unitId = into.id;
      if (w.player.unitId === u.id) w.player.unitId = into.id;
      const ku = ctx.known.get(u.id);
      ctx.known.delete(u.id);
      if (into.playerCommand) {
        const ki = ctx.known.get(into.id);
        if (seen || !ki) ctx.known.set(into.id, snapshotOf(into, ctx.to));
        else if (ku) addTo(ki.composition, ku.composition);
      }
      if (seen) ctx.lines.push(`${u.name} joins ${into.name}.`);
      ctx.events.push({ type: "unit_merged", payload: { unitId: u.id, intoUnitId: into.id, composition: u.composition } });
      break;
    }
    case "apply_loss": {
      const u = unit(e.unitId);
      need(u, `unknown unit "${e.unitId}"`);
      if (!u) return errs;
      const have = armTotals(u.composition, e.arm);
      const guns = e.guns ?? 0;
      if (e.men > have.men) errs.push(`${u.name} cannot lose ${e.men} ${e.arm}: it has ${have.men}`);
      if (guns > have.guns) errs.push(`${u.name} cannot lose ${guns} guns (${e.arm}): it has ${have.guns} with that arm`);
      if (errs.length) return errs;
      take(u.composition, e.arm, e.men, guns);
      if (eye(u) && (e.men > 0 || guns > 0)) {
        const what = [e.men > 0 ? `${e.men} ${e.arm === "mixed" ? "men" : e.arm}` : "", guns > 0 ? `${guns} gun${guns === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
        ctx.lines.push(`${u.name} loses ${what} (${e.cause}).`);
      }
      ctx.events.push({ type: "loss_applied", payload: { unitId: u.id, side: u.side, arm: e.arm, men: e.men, guns, cause: e.cause } });
      break;
    }
    case "set_unit": {
      const u = unit(e.unitId);
      need(u, `unknown unit "${e.unitId}"`);
      if (!u) return errs;
      const seen = eye(u);
      if (e.posture !== undefined && e.posture !== u.posture) {
        u.posture = e.posture;
        if (seen) ctx.lines.push(`${u.name} is now ${u.posture}.`);
      }
      if (e.fatigue !== undefined && e.fatigue !== u.fatigue) {
        u.fatigue = e.fatigue;
        if (seen) ctx.lines.push(`${u.name} is ${FATIGUE_WORD[u.fatigue] ?? "tired"}.`);
      }
      if (e.ammoPct !== undefined && e.ammoPct !== u.ammoPct) {
        u.ammoPct = e.ammoPct;
        if (seen) ctx.lines.push(`${u.name} has about ${Math.round(u.ammoPct)}% of its ammunition.`);
      }
      if (e.foodDays !== undefined && e.foodDays !== u.foodDays) {
        u.foodDays = e.foodDays;
        if (seen) ctx.lines.push(`${u.name} has food for ${u.foodDays} day${u.foodDays === 1 ? "" : "s"}.`);
      }
      if (e.positionNote !== undefined) u.positionNote = e.positionNote;
      // Hidden: never reported to the player.
      if (e.intent !== undefined) u.intent = e.intent;
      if (e.believes !== undefined) u.believes = [...e.believes];
      ctx.events.push({ type: "unit_set", payload: { ...e } });
      break;
    }
    case "set_person": {
      const p = person(e.personId);
      need(p, `unknown person "${e.personId}"`);
      if (e.placeId !== undefined) need(place(e.placeId), `unknown place "${e.placeId}"`);
      if (e.unitId !== undefined) need(unit(e.unitId), `unknown unit "${e.unitId}"`);
      if (errs.length || !p) return errs;
      if (p.status === "dead") {
        if (e.status !== undefined && e.status !== "dead") return [`${p.name} is dead and stays dead`];
        if ((e.placeId !== undefined && e.placeId !== p.placeId) || (e.unitId !== undefined && e.unitId !== p.unitId)) return [`${p.name} is dead and cannot go anywhere`];
      }
      const visible = p.knownToPlayer !== false && p.id !== w.player.personId;
      const wasHere = p.placeId === here();
      if (e.status !== undefined && e.status !== p.status) {
        p.status = e.status;
        if (visible && wasHere) ctx.lines.push(`${p.name} is ${p.status}.`);
      }
      if (e.placeId !== undefined && e.placeId !== p.placeId) {
        p.placeId = e.placeId;
        if (visible && wasHere) ctx.lines.push(`${p.name} leaves for ${pname(e.placeId)}.`);
        else if (visible && e.placeId === here()) ctx.lines.push(`${p.name} arrives.`);
      }
      if (e.unitId !== undefined) p.unitId = e.unitId;
      ctx.events.push({ type: "person_set", payload: { ...e } });
      break;
    }
    case "move_player": {
      const me = person(w.player.personId);
      need(place(e.toPlaceId), `unknown place "${e.toPlaceId}"`);
      if (e.unitId !== undefined) need(unit(e.unitId), `unknown unit "${e.unitId}"`);
      if (me) need(me.status !== "dead", `${me.name} is dead and cannot move`);
      if (errs.length) return errs;
      const who = me?.name ?? "The character";
      const te = travelError(w, ctx, who, ctx.playerOrigin, e.toPlaceId, { foot: false, horse: true, guns: false });
      if (te) return [te];
      const fromPlace = w.player.placeId;
      w.player.placeId = e.toPlaceId;
      // unitId only records which unit he is with. It moves nothing: that unit needs its own move_unit,
      // and the plan is refused unless the unit ends the turn where he does.
      if (e.unitId !== undefined) w.player.unitId = e.unitId;
      if (e.unitId !== undefined) ctx.playerWith = e.unitId;
      else delete ctx.playerWith;
      if (me) me.placeId = e.toPlaceId;
      // He is standing on it, so he knows it is there.
      const dest = place(e.toPlaceId)!;
      if (dest.knownToPlayer === false) {
        dest.knownToPlayer = true;
        ctx.events.push({ type: "place_revealed", payload: { placeId: dest.id, because: "the character went there" } });
      }
      if (fromPlace !== e.toPlaceId) ctx.lines.push(`${who} is now at ${pname(e.toPlaceId)}.`);
      ctx.events.push({ type: "player_moved", payload: { from: fromPlace, to: e.toPlaceId, unitId: w.player.unitId } });
      break;
    }
    case "observe": {
      need(e.source.trim() !== "", "an observation needs a source (who or what it came from)");
      need(e.statement.trim() !== "", "an observation needs a statement");
      if (e.subject.id !== undefined) {
        if (e.subject.kind === "unit") need(unit(e.subject.id), `unknown unit "${e.subject.id}"`);
        if (e.subject.kind === "person") need(person(e.subject.id), `unknown person "${e.subject.id}"`);
        if (e.subject.kind === "place") need(place(e.subject.id), `unknown place "${e.subject.id}"`);
        if (e.subject.kind === "route") need(route(e.subject.id), `unknown route "${e.subject.id}"`);
      }
      if (e.placeId !== undefined) need(place(e.placeId), `unknown place "${e.placeId}"`);
      if (errs.length) return errs;
      const id = newBeliefId(w, ctx);
      const observedAt = addMinutes(ctx.to, -Math.round((e.observedHoursAgo ?? 0) * 60));
      const superseded: string[] = [];
      if (e.placeId !== undefined && e.subject.id !== undefined) {
        // A fresh word on where something is replaces the last word on where it was.
        for (const b of w.beliefs) {
          if (b.holder !== w.player.personId || b.supersededBy !== undefined) continue;
          if (b.subject.kind !== e.subject.kind || b.subject.id !== e.subject.id) continue;
          if (b.placeId === undefined && (b.state ?? "current") !== "lost") continue;
          b.supersededBy = id;
          superseded.push(b.id);
        }
      }
      const belief: Belief = {
        id,
        holder: w.player.personId,
        subject: { kind: e.subject.kind, ...(e.subject.id !== undefined ? { id: e.subject.id } : {}) },
        statement: e.statement,
        ...(e.placeId !== undefined ? { placeId: e.placeId } : {}),
        ...(e.strength ? { strength: { ...e.strength } } : {}),
        confidence: e.confidence,
        basis: e.basis,
        source: e.source,
        observedAt,
        learnedAt: ctx.to,
        staleAfterHours: e.staleAfterHours ?? 12,
        state: "current",
      };
      w.beliefs.push(belief);
      if (e.subject.kind === "unit" && e.subject.id !== undefined && e.placeId !== undefined) {
        const u = unit(e.subject.id);
        const k = u?.playerCommand ? ctx.known.get(u.id) : undefined;
        if (u && k && !eye(u)) {
          if (k.placeId !== e.placeId) delete k.positionNote;
          k.placeId = e.placeId;
          k.asOf = observedAt;
        }
      }
      if (e.subject.kind === "matter" && e.subject.id !== undefined) learnFact(w, ctx, e.subject.id);
      if (e.subject.kind === "route" && e.subject.id !== undefined) {
        // He has now seen or been told how the crossing stands, so he knows the truth of it.
        const r = route(e.subject.id);
        if (r && r.knownCrossing !== undefined) {
          delete r.knownCrossing;
          ctx.events.push({ type: "crossing_learned", payload: { routeId: r.id } });
        }
      }
      ctx.lines.push(`${e.statement} (${e.source})`);
      ctx.events.push({ type: "belief_added", payload: { belief, superseded } });
      break;
    }
    case "lose_track": {
      need(e.statement.trim() !== "", "losing track needs a statement");
      if (e.subject.id !== undefined) {
        if (e.subject.kind === "unit") need(unit(e.subject.id), `unknown unit "${e.subject.id}"`);
        if (e.subject.kind === "person") need(person(e.subject.id), `unknown person "${e.subject.id}"`);
        if (e.subject.kind === "place") need(place(e.subject.id), `unknown place "${e.subject.id}"`);
        if (e.subject.kind === "route") need(route(e.subject.id), `unknown route "${e.subject.id}"`);
      }
      if (errs.length) return errs;
      const id = newBeliefId(w, ctx);
      let last: Belief | undefined;
      const superseded: string[] = [];
      if (e.subject.id !== undefined) {
        for (const b of w.beliefs) {
          if (b.holder !== w.player.personId || b.supersededBy !== undefined) continue;
          if (b.subject.kind !== e.subject.kind || b.subject.id !== e.subject.id) continue;
          if (b.placeId === undefined && (b.state ?? "current") !== "lost") continue;
          if (b.id.startsWith(RETURN_PREFIX)) continue;
          if (!last || b.observedAt >= last.observedAt) last = b;
          b.supersededBy = id;
          superseded.push(b.id);
        }
      }
      const belief: Belief = {
        id,
        holder: w.player.personId,
        subject: { kind: e.subject.kind, ...(e.subject.id !== undefined ? { id: e.subject.id } : {}) },
        statement: e.statement,
        // Where he last had it, so the map can show the place he lost it from.
        ...(last?.placeId !== undefined ? { placeId: last.placeId } : {}),
        ...(last?.strength ? { strength: { ...last.strength } } : {}),
        confidence: "guess",
        basis: last?.basis ?? "inferred",
        source: last?.source ?? "lost touch",
        observedAt: last?.observedAt ?? ctx.to,
        learnedAt: ctx.to,
        staleAfterHours: last?.staleAfterHours ?? 12,
        state: "lost",
      };
      w.beliefs.push(belief);
      ctx.lines.push(e.statement);
      ctx.events.push({ type: "track_lost", payload: { belief, superseded } });
      break;
    }
    case "set_fact": {
      setFact(w, ctx, e);
      break;
    }
    case "send_letter": {
      const from = person(e.from);
      const to = person(e.to);
      need(from, `unknown person "${e.from}" (letters go between person ids)`);
      need(to, `unknown person "${e.to}" (letters go between person ids)`);
      if (from) need(from.status !== "dead", `${from.name} is dead and cannot write`);
      if (errs.length) return errs;
      let n = w.letters.length;
      let id: string;
      do id = `letter:${++n}`;
      while (w.letters.some((l) => l.id === id));
      const letter = { id, from: e.from, to: e.to, writtenAt: ctx.from, dueAt: addMinutes(ctx.from, Math.round(e.etaHours * 60)), status: "in_transit" as const, summary: e.summary, body: e.body };
      w.letters.push(letter);
      ctx.events.push({ type: "letter_sent", payload: letter });
      break;
    }
    case "set_intent": {
      w.intent = { from: e.from, givenAt: ctx.to, headline: e.headline, points: [...e.points] };
      ctx.lines.push(`New intent from ${e.from}: ${e.headline}`);
      ctx.events.push({ type: "intent_set", payload: w.intent });
      break;
    }
    case "reveal_place": {
      const p = place(e.placeId);
      need(p, `unknown place "${e.placeId}"`);
      if (!p) return errs;
      if (p.knownToPlayer === false) {
        p.knownToPlayer = true;
        ctx.lines.push(`${p.name} is now on the map.`);
      }
      ctx.events.push({ type: "place_revealed", payload: { placeId: p.id } });
      break;
    }
    case "reveal_route": {
      const r = route(e.routeId);
      need(r, `unknown route "${e.routeId}"`);
      if (!r) return errs;
      if (r.knownToPlayer === false) {
        r.knownToPlayer = true;
        const a = place(r.from);
        const b = place(r.to);
        ctx.lines.push(a && b && a.knownToPlayer !== false && b.knownToPlayer !== false ? `A way between ${a.name} and ${b.name} is now known.` : "A new way is now known.");
      }
      ctx.events.push({ type: "route_revealed", payload: { routeId: r.id } });
      break;
    }
    case "set_crossing": {
      const r = route(e.routeId);
      need(r, `unknown route "${e.routeId}"`);
      if (!r) return errs;
      if (!r.crossing) return [`route "${e.routeId}" is not a river crossing, so set_crossing cannot be used on it`];
      // The truth changes. What he believes about the crossing stays as it was until an observation of this route.
      if (r.knownCrossing === undefined) r.knownCrossing = { ...r.crossing };
      r.crossing = { ...e.crossing };
      ctx.events.push({ type: "crossing_set", payload: { routeId: r.id, crossing: r.crossing } });
      break;
    }
    case "update_theatre_force": {
      const t = w.theatre;
      if (!t) return [NO_THEATRE];
      const at = t.forces.findIndex((f) => f.id === e.forceId);
      const existing = at >= 0 ? t.forces[at]! : undefined;
      if (e.remove) {
        if (!existing) return [`unknown theatre force "${e.forceId}": there is nothing of that id on the operational sheet to remove`];
        t.forces.splice(at, 1);
        t.asOf = ctx.to;
        ctx.lines.push(`${WIDER_PREFIX}${existing.name} is taken off the operational sheet.`);
        ctx.events.push({ type: "theatre_force_removed", payload: { forceId: existing.id, name: existing.name } });
        break;
      }
      for (const [what, lon, lat] of [["its place", e.lon, e.lat] as const, ...(e.heading ?? []).map((p, i) => [`heading point ${i + 1}`, p[0], p[1]] as const)]) {
        const b = t.bounds;
        const out = (lon !== undefined && (lon < b.west || lon > b.east)) || (lat !== undefined && (lat < b.south || lat > b.north));
        if (out) errs.push(`theatre force "${e.forceId}": ${what} (${lon ?? "?"}, ${lat ?? "?"}) is outside the operational sheet (longitude ${b.west} to ${b.east}, latitude ${b.south} to ${b.north})`);
      }
      if (!existing) {
        const missing = (["name", "side", "strengthText", "lon", "lat", "stance", "note"] as const).filter((k) => e[k] === undefined || (typeof e[k] === "string" && (e[k] as string).trim() === ""));
        if (missing.length) errs.push(`theatre force "${e.forceId}" is not on the operational sheet, and a new force needs ${missing.join(", ")}`);
        if (errs.length) return errs;
        const f: TheatreForce = {
          id: e.forceId,
          scale: "both",
          echelon: e.echelon ?? "corps",
          branch: e.branch ?? "infantry",
          name: e.name!,
          side: e.side!,
          ...(e.commander !== undefined ? { commander: e.commander } : {}),
          strengthText: e.strengthText!,
          lon: e.lon!,
          lat: e.lat!,
          stance: e.stance!,
          heading: (e.heading ?? []).map((p) => [p[0], p[1]] as [number, number]),
          note: e.note!,
          tacticalUnitIds: [],
          certainty: e.certainty ?? "probable",
        };
        t.forces.push(f);
        t.asOf = ctx.to;
        ctx.lines.push(`${WIDER_PREFIX}${f.name} (${f.strengthText}) is now on the operational sheet, ${STANCE_WORD[f.stance]}. ${f.note}`);
        ctx.events.push({ type: "theatre_force_added", payload: { force: f } });
        break;
      }
      if (errs.length) return errs;
      const f = existing;
      const before = JSON.stringify(f);
      const said: string[] = [];
      if (e.name !== undefined && e.name !== f.name) (said.push(`now known as ${e.name}`), (f.name = e.name));
      if (e.side !== undefined) f.side = e.side;
      if (e.echelon !== undefined) f.echelon = e.echelon;
      if (e.branch !== undefined) f.branch = e.branch;
      if (e.commander !== undefined && e.commander !== f.commander) ((f.commander = e.commander), said.push(`now under ${e.commander}`));
      if (e.strengthText !== undefined && e.strengthText !== f.strengthText) ((f.strengthText = e.strengthText), said.push(`strength now ${e.strengthText}`));
      if ((e.lon !== undefined && e.lon !== f.lon) || (e.lat !== undefined && e.lat !== f.lat)) said.push("it has moved on the sheet");
      if (e.lon !== undefined) f.lon = e.lon;
      if (e.lat !== undefined) f.lat = e.lat;
      if (e.stance !== undefined && e.stance !== f.stance) ((f.stance = e.stance), said.push(`now ${STANCE_WORD[e.stance]}`));
      if (e.heading !== undefined && JSON.stringify(e.heading) !== JSON.stringify(f.heading ?? [])) ((f.heading = e.heading.map((p) => [p[0], p[1]] as [number, number])), said.push(e.heading.length ? "its line of march is redrawn" : "its line of march is rubbed out"));
      if (e.certainty !== undefined && e.certainty !== f.certainty) ((f.certainty = e.certainty), said.push(`the picture of it is now ${CERTAINTY_WORD[e.certainty]}`));
      const noteChanged = e.note !== undefined && e.note !== f.note;
      if (e.note !== undefined) f.note = e.note;
      if (JSON.stringify(f) !== before) {
        t.asOf = ctx.to;
        ctx.lines.push(`${WIDER_PREFIX}${f.name}: ${said.length ? `${said.join("; ")}.` : "the note on it is revised."}${noteChanged ? ` ${f.note}` : ""}`);
        ctx.events.push({ type: "theatre_force_updated", payload: { force: structuredClone(f) } });
      }
      break;
    }
    case "set_theatre_place": {
      const t = w.theatre;
      if (!t) return [NO_THEATRE];
      const p = t.places.find((x) => x.id === e.placeId);
      if (!p) return [`unknown theatre place "${e.placeId}": set_theatre_place takes the id of a place on the operational sheet, not one on the tactical sketch`];
      const heldChanged = p.held !== e.held;
      const noteChanged = e.note !== undefined && e.note !== p.note;
      p.held = e.held;
      if (e.note !== undefined) p.note = e.note;
      if (heldChanged || noteChanged) {
        t.asOf = ctx.to;
        ctx.lines.push(`${WIDER_PREFIX}${p.name} is ${heldChanged ? "now " : "still "}${HELD_WORD[p.held]}.${noteChanged ? ` ${p.note}` : ""}`);
        ctx.events.push({ type: "theatre_place_set", payload: { placeId: p.id, held: p.held, ...(p.note !== undefined ? { note: p.note } : {}) } });
      }
      break;
    }
    case "update_strategic": {
      const s = w.strategic;
      if (!s) return [NO_STRATEGIC];
      const said: string[] = [];
      if (e.headline !== undefined && e.headline !== s.headline) ((s.headline = e.headline), said.push(e.headline));
      if (e.summary !== undefined && e.summary !== s.summary) ((s.summary = e.summary), said.push("The summary of the war is brought up to date."));
      for (const f of e.fronts ?? []) {
        const at = s.fronts.findIndex((x) => x.id === f.id);
        if (at >= 0 && JSON.stringify(s.fronts[at]) === JSON.stringify(f)) continue;
        if (at >= 0) s.fronts[at] = { ...f };
        else s.fronts.push({ ...f });
        said.push(`${f.name}: ${f.situation}`);
      }
      for (const p of e.politics ?? []) {
        const at = s.politics.findIndex((x) => x.id === p.id);
        if (at >= 0 && JSON.stringify(s.politics[at]) === JSON.stringify(p)) continue;
        if (at >= 0) s.politics[at] = { ...p };
        else s.politics.push({ ...p });
        said.push(`${p.place}: ${p.title}`);
      }
      if (e.watch !== undefined && JSON.stringify(e.watch) !== JSON.stringify(s.watch ?? [])) ((s.watch = [...e.watch]), said.push("The list of what to watch is revised."));
      if (said.length) {
        s.asOf = ctx.to;
        for (const line of said) ctx.lines.push(`${WIDER_PREFIX}${line}`);
        ctx.events.push({ type: "strategic_updated", payload: { ...e } });
      }
      break;
    }
    case "note_divergence": {
      const s = w.strategic;
      if (!s) return [NO_STRATEGIC];
      const d = e.divergence;
      if (d.sortDate > ctx.to) return [`divergence "${d.id}" is dated ${d.sortDate}, after the end of this turn (${ctx.to}): the list records only what has already happened, never what comes next`];
      for (const k of ["when", "topic", "otl", "ittl"] as const) need(d[k].trim() !== "", `divergence "${d.id}" needs "${k}"`);
      if (errs.length) return errs;
      const at = s.divergences.findIndex((x) => x.id === d.id);
      if (at >= 0 && JSON.stringify(s.divergences[at]) === JSON.stringify(d)) break;
      if (at >= 0) s.divergences[at] = { ...d };
      else s.divergences.push({ ...d });
      // Oldest first. The sort is stable, so entries of the same date keep the order they were noted in.
      s.divergences.sort((a, b) => (a.sortDate < b.sortDate ? -1 : a.sortDate > b.sortDate ? 1 : 0));
      s.asOf = ctx.to;
      ctx.lines.push(`${WIDER_PREFIX}a difference from real history is ${at >= 0 ? "corrected" : "noted"}: ${d.topic} (${d.when}).`);
      ctx.events.push({ type: "divergence_noted", payload: { divergence: { ...d }, replaced: at >= 0 } });
      break;
    }
  }

  // Whatever now stands where he stands, he can count for himself.
  for (const u of w.units) if (eye(u)) ctx.known.set(u.id, snapshotOf(u, ctx.to));
  return errs;
}
