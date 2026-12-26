import { PlayerView } from "@desk/contracts";
import type { Belief, MapMarker, MarkerKind, Place, Unit, ViewBelief, ViewPerson, ViewUnit, World } from "@desk/contracts";
import { formatGameTime, hoursBetween, hoursOfDaylightLeft, isNight, minuteOfDay } from "./time.ts";
import { buildSight, theatreForView, tierOf } from "./fog.ts";
import { branchOfComposition, branchOfWords, echelonOfMen, echelonOfWords } from "./echelon.ts";
import { reachArea } from "./reach.ts";
import { commas, describeComposition, parseReturn, snapshotOf, sumGuns, sumMen, type Snapshot } from "./returns.ts";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * How fast a stale marker's circle of doubt grows, in schematic units per hour.
 * One schematic unit is about a quarter of a mile, so this is a formed body at about 1 mph made good:
 * slower than a march rate, because nobody marches in a straight line for hours on end.
 */
const DRIFT_UNITS_PER_HOUR = 4;
const DRIFT_MAX = 40;

/** The character's live (not superseded) beliefs, in stored order. */
export function playerBeliefs(world: World): Belief[] {
  return world.beliefs.filter((b) => b.holder === world.player.personId && b.supersededBy === undefined);
}

/** What the character knows of one of his own units that is out of his sight. */
export function lastKnown(world: World, unit: Unit): Snapshot {
  const about = playerBeliefs(world)
    .filter((b) => b.subject.kind === "unit" && b.subject.id === unit.id && (b.state ?? "current") === "current")
    .map((b, i) => ({ b, i }))
    .sort((p, q) => (p.b.observedAt < q.b.observedAt ? 1 : p.b.observedAt > q.b.observedAt ? -1 : q.i - p.i))
    .map((p) => p.b);
  for (const b of about) {
    const ret = parseReturn(b);
    if (ret) return ret;
  }
  // No return on file. The engine writes one whenever a unit is out of sight at the end of a turn,
  // so this branch is only reached in a hand-made starting position, where the record is what he knows.
  const pos = about.find((b) => b.placeId !== undefined);
  const base = snapshotOf(unit, world.now);
  if (pos) return { ...base, placeId: pos.placeId!, asOf: pos.observedAt, ...(pos.placeId !== unit.placeId ? { positionNote: undefined } : {}) };
  return base;
}

function strengthText(b: { strength?: { low: number; best: number; high: number } | undefined }): string | undefined {
  if (!b.strength) return undefined;
  const { low, best, high } = b.strength;
  return low === high ? commas(best) : `about ${commas(best)}`;
}

export function buildPlayerView(world: World): PlayerView {
  const now = world.now;
  const knownPlaces = new Map<string, Place>();
  for (const p of world.places) if (p.knownToPlayer !== false) knownPlaces.set(p.id, p);
  const placeName = (id: string | undefined) => (id !== undefined ? knownPlaces.get(id)?.name : undefined);
  const peopleById = new Map(world.people.map((p) => [p.id, p]));
  const me = peopleById.get(world.player.personId);
  const here = world.player.placeId;

  /* own force */
  const ownUnits = world.units.filter((u) => u.playerCommand === true);
  const ownIds = new Set(ownUnits.map((u) => u.id));
  const ownForce: ViewUnit[] = ownUnits.map((u) => {
    const underEye = u.placeId === here;
    const s = underEye ? snapshotOf(u, now) : lastKnown(world, u);
    const commander = u.commanderId ? peopleById.get(u.commanderId) : undefined;
    return {
      id: u.id,
      name: u.name,
      ...(commander && commander.knownToPlayer !== false ? { commander: commander.name } : {}),
      composition: s.composition,
      totalMen: sumMen(s.composition),
      guns: sumGuns(s.composition),
      placeId: s.placeId,
      placeName: placeName(s.placeId) ?? "place not known",
      ...(s.positionNote ? { positionNote: s.positionNote } : {}),
      posture: s.posture,
      fatigue: s.fatigue,
      ammoPct: s.ammoPct,
      foodDays: s.foodDays,
      underEye,
      asOf: underEye ? now : s.asOf,
    };
  });
  const ownById = new Map(ownForce.map((u) => [u.id, u]));

  /* beliefs */
  const mine = playerBeliefs(world);
  const beliefs: ViewBelief[] = mine.map((b) => {
    const ageHours = round2(Math.max(0, hoursBetween(b.observedAt, now)));
    const pn = placeName(b.placeId);
    return {
      id: b.id,
      subject: { kind: b.subject.kind, ...(b.subject.id !== undefined ? { id: b.subject.id } : {}) },
      statement: b.statement,
      ...(b.placeId !== undefined ? { placeId: b.placeId } : {}),
      ...(b.strength ? { strength: { low: b.strength.low, best: b.strength.best, high: b.strength.high } } : {}),
      confidence: b.confidence,
      basis: b.basis,
      source: b.source,
      observedAt: b.observedAt,
      learnedAt: b.learnedAt,
      staleAfterHours: b.staleAfterHours ?? 12,
      state: b.state ?? "current",
      ageHours,
      stale: ageHours > (b.staleAfterHours ?? 12),
      ...(pn !== undefined ? { placeName: pn } : {}),
    };
  });

  /* markers */
  const markers: MapMarker[] = [];
  for (const u of ownForce) {
    const place = knownPlaces.get(u.placeId);
    if (!place) continue;
    markers.push({
      id: `own:${u.id}`,
      label: u.name,
      side: world.units.find((t) => t.id === u.id)!.side,
      kind: u.underEye ? "own" : "own_detached",
      placeId: place.id,
      x: place.x,
      y: place.y,
      strengthText: describeComposition(u.composition),
      ageHours: u.underEye ? 0 : round2(Math.max(0, hoursBetween(u.asOf, now))),
      source: u.underEye ? "own eyes" : "last return",
      confidence: u.underEye ? "certain" : "probable",
      tier: tierOf({ own: true, underEye: u.underEye }),
      driftRadius: 0,
      driftArea: [],
      // His own units: he knows what they are. Numbers are the view's own (exact under his eye, else as last returned).
      echelon: world.units.find((t) => t.id === u.id)!.echelon ?? echelonOfMen(u.totalMen),
      branch: branchOfComposition(u.composition),
    });
  }
  const unitsById = new Map(world.units.map((u) => [u.id, u]));
  const drifting: { id: string; from: [number, number]; hours: number; echelon: MapMarker["echelon"]; branch: MapMarker["branch"] }[] = [];
  const mySide = me?.side ?? ownUnits[0]?.side;
  for (const b of beliefs) {
    if (b.subject.kind !== "unit" || b.placeId === undefined) continue;
    if (b.subject.id !== undefined && ownIds.has(b.subject.id)) continue; // his own units have their own marker
    const place = knownPlaces.get(b.placeId);
    if (!place) continue;
    const subjectUnit = b.subject.id !== undefined ? unitsById.get(b.subject.id) : undefined;
    let kind: MarkerKind;
    if (b.state === "lost") kind = "lost";
    else if (b.stale) kind = "stale";
    else if (b.basis === "saw" && b.ageHours < 1) kind = "seen";
    else kind = "reported";
    const st = strengthText(b);
    // Rank and arm come from the name it goes by, the report's own words and the reported strength: never from the true numbers.
    const label = subjectUnit?.name ?? b.statement;
    const words = `${label} ${b.statement}`;
    const echelon = echelonOfWords(words) ?? (b.strength ? echelonOfMen(b.strength.best) : undefined) ?? subjectUnit?.echelon ?? "brigade";
    const branch = branchOfWords(words);
    const otherSide = subjectUnit === undefined || subjectUnit.side !== mySide;
    if ((otherSide || kind === "lost") && kind !== "seen" && b.ageHours > 0.25) drifting.push({ id: `belief:${b.id}`, from: [place.x, place.y], hours: b.ageHours, echelon, branch });
    markers.push({
      id: `belief:${b.id}`,
      // The label is the name the unit goes by. Its strength, place and purpose come only from the belief.
      label,
      side: subjectUnit?.side ?? "neutral",
      kind,
      placeId: place.id,
      x: place.x,
      y: place.y,
      ...(st !== undefined ? { strengthText: st } : {}),
      ageHours: b.ageHours,
      source: b.source,
      confidence: b.confidence,
      // A unit counts as of his own side only when it is a known unit on the side he serves.
      tier: tierOf({ own: false, confidence: b.confidence, basis: b.basis, ageHours: b.ageHours, staleAfterHours: b.staleAfterHours, lost: b.state === "lost", otherSidePosition: subjectUnit === undefined || subjectUnit.side !== mySide }),
      driftRadius: kind === "stale" || kind === "lost" ? round2(Math.min(DRIFT_MAX, b.ageHours * DRIFT_UNITS_PER_HOUR)) : 0,
      driftArea: [],
      echelon,
      branch,
    });
  }

  /* people: where and how they are is shown only as far as he can see or has been told */
  const personBeliefPlace = (id: string) => {
    const b = mine.filter((x) => x.subject.kind === "person" && x.subject.id === id && x.placeId !== undefined && (x.state ?? "current") === "current").sort((p, q) => (p.observedAt < q.observedAt ? 1 : -1))[0];
    return b ? placeName(b.placeId) : undefined;
  };
  /** Where he last heard that a person's unit was: the same report the map marker is drawn from. */
  const unitBeliefPlace = (personId: string, unitId: string | undefined) => {
    const b = mine
      .filter((x) => x.subject.kind === "unit" && x.subject.id !== undefined && x.placeId !== undefined && (x.state ?? "current") === "current")
      .filter((x) => x.subject.id === unitId || unitsById.get(x.subject.id!)?.commanderId === personId)
      .sort((p, q) => (p.observedAt < q.observedAt ? 1 : -1))[0];
    const name = b ? placeName(b.placeId) : undefined;
    return name !== undefined ? `${name}, as last reported` : undefined;
  };
  const people: ViewPerson[] = world.people
    .filter((p) => p.knownToPlayer !== false)
    .map((p) => {
      const ownUnit = p.unitId !== undefined ? ownById.get(p.unitId) : undefined;
      const inSight = p.id === world.player.personId || p.placeId === here || (ownUnit?.underEye === true && p.placeId === ownUnit.placeId);
      let where: string;
      if (inSight) where = placeName(p.placeId) ?? "here";
      else where = personBeliefPlace(p.id) ?? (ownUnit ? `with ${ownUnit.name}, last reported at ${ownUnit.placeName}` : (unitBeliefPlace(p.id, p.unitId) ?? "whereabouts not known"));
      return {
        id: p.id,
        name: p.name,
        role: p.role,
        side: p.side,
        where,
        status: inSight ? (p.status ?? "well") : "no fresh word",
        ...(p.note !== undefined ? { note: p.note } : {}),
      };
    });

  const companions = world.people
    .filter((p) => p.knownToPlayer !== false && p.id !== world.player.personId && p.placeId === here && (p.status ?? "well") !== "dead" && p.status !== "missing")
    .map((p) => p.name);

  const places = world.places.filter((p) => p.knownToPlayer !== false);
  // A crossing is shown as he believes it to be. The belief field itself never leaves the engine.
  const routes = world.routes
    .filter((r) => r.knownToPlayer !== false && knownPlaces.has(r.from) && knownPlaces.has(r.to))
    .map((r) => {
      const { knownCrossing, crossing, ...rest } = r;
      const shown = knownCrossing ?? crossing;
      return { ...rest, ...(shown ? { crossing: { ...shown } } : {}) };
    });
  // Where each force he has no fresh word of could have got to, over the ground and the crossings as he knows them.
  for (const d of drifting) {
    const m = markers.find((x) => x.id === d.id);
    if (m) m.driftArea = reachArea({ map: world.map, places, routes, from: d.from, hours: d.hours, echelon: d.echelon, branch: d.branch });
  }
  const letters = world.letters.filter((l) => l.status === "arrived" && l.to === world.player.personId);

  /* fog of war: watched ground, from his own units and his beliefs only */
  const sight = buildSight({
    map: world.map,
    here: knownPlaces.get(here),
    night: isNight(minuteOfDay(now), world.sunrise, world.sunset),
    now,
    ownForce,
    ownAge: new Map(ownForce.map((u) => [u.id, u.underEye ? 0 : round2(Math.max(0, hoursBetween(u.asOf, now)))])),
    ownIds,
    beliefs,
    knownPlaces,
  });

  /* the wider pictures: player-safe content, passed through; tied forces take their doubt from his beliefs */
  const theatre = world.theatre ? theatreForView(world.theatre, beliefs, ownForce, (u) => describeComposition(u.composition)) : undefined;

  const view = {
    campaignName: world.campaignName,
    now,
    nowText: formatGameTime(now),
    hoursOfDaylightLeft: hoursOfDaylightLeft(now, world.sunrise, world.sunset),
    character: {
      name: me?.name ?? world.player.personId,
      placeId: here,
      placeName: placeName(here) ?? "place not known",
      ...(companions.length ? { with: companions.slice(0, 6).join(", ") } : {}),
    },
    intent: world.intent,
    standingOrders: world.standingOrders ?? [],
    ownForce,
    beliefs,
    people,
    letters,
    map: world.map,
    places,
    routes,
    markers,
    sight,
    ...(theatre ? { theatre } : {}),
    ...(world.strategic ? { strategic: world.strategic } : {}),
    background: world.background,
  };
  // Parsing copies the data and drops any field the view's schema does not name.
  return PlayerView.parse(view);
}
