/**
 * Fog of war: how firmly each marker is held, which ground is watched, and how sure the
 * operational sheet is of the forces that stand for units on the tactical one.
 *
 * Everything here is worked out from what the character already has: his own units as he last
 * knew them, his beliefs, and the sketch map he is shown. Nothing here is given a true unit record.
 */
import type { Confidence, MapMarker, MapSketch, Place, PlayerView, Theatre, TheatreForce, ViewBelief, ViewUnit } from "@desk/contracts";
import { commas } from "./returns.ts";

const round2 = (n: number) => Math.round(n * 100) / 100;

export type Tier = MapMarker["tier"];

/* ───────────── tiers ───────────── */

/** A report counts as fresh while it is younger than this share of the time it takes to go stale. */
export const FRESH_SHARE = 1 / 3;
/** The place of a unit that is not of his own side is fresh for this long at most: such units move. */
export const OTHER_SIDE_FRESH_HOURS = 2;

export type TierInput =
  /** One of his own units: under his eye, or elsewhere and known by its last return. */
  | { own: true; underEye: boolean }
  | {
      own: false;
      confidence: Confidence;
      basis: "saw" | "told" | "inferred";
      ageHours: number;
      staleAfterHours: number;
      lost: boolean;
      /** The marker places a unit that is not of the character's own side (or of no known side). */
      otherSidePosition: boolean;
    };

/**
 * THE TIER RULE. This is the one place it is written down; the map, the prompts and the tests
 * all take it from here.
 *
 *   own units
 *     under his eye ................................................ clear
 *     elsewhere, known by report ................................... likely
 *   beliefs, tried in this order
 *     1. lost, or stale (older than staleAfterHours) ............... unknown
 *     2. confidence "guess" or "rumour" ............................ unknown
 *     3. fresh, and either seen (basis "saw") or "certain" ......... clear
 *     4. everything else: "probable", or seen or certain but ageing  likely
 *
 *   fresh = younger than a third of staleAfterHours, and, when the marker places a unit that is
 *   not of his own side, also younger than two hours.
 */
export function tierOf(m: TierInput): Tier {
  if (m.own) return m.underEye ? "clear" : "likely";
  if (m.lost || m.ageHours > m.staleAfterHours) return "unknown";
  if (m.confidence === "guess" || m.confidence === "rumour") return "unknown";
  const fresh = m.ageHours < m.staleAfterHours * FRESH_SHARE && (!m.otherSidePosition || m.ageHours < OTHER_SIDE_FRESH_HOURS);
  if (fresh && (m.basis === "saw" || m.confidence === "certain")) return "clear";
  return "likely";
}

/* ───────────── sight ───────────── */

/**
 * THE SIGHT RULE. Radii are in schematic units; one unit is about a quarter of a mile.
 *
 *   "eyes"   where the character stands. 6 units, then, in this order:
 *              + 1 unit for every 25 m his ground stands above the country round it (at most + 4;
 *                nothing is taken off for low ground). "The country round it" is the mean of eight
 *                heights on a ring 10 units out, read from map.elevation; no grid, no bonus.
 *              capped at 3 units when he stands in a wood (the place is a wood, or lies inside a
 *                wood outline of map.terrain);
 *              halved between sunset and sunrise.
 *   "own"    each unit of his command that is elsewhere, at the place of its last report and with
 *            that report's age. 4 units; 6 for scouts and cavalry screens, which here means a
 *            body that is all mounted or that was last reported "watching". Not adjusted for
 *            ground or the hour: the report is what he has, not a view of his own.
 *   "report" the place of each belief about a unit (not one of his own, which have their patch
 *            already) that is current, not stale, and was seen or told. 2.5 units.
 *
 * Nothing here is derived from where any unit truly is.
 */
export const SIGHT_EYES = 6;
export const SIGHT_OWN = 4;
export const SIGHT_SCOUTS = 6;
export const SIGHT_REPORT = 2.5;
export const SIGHT_WOOD_CAP = 3;
export const SIGHT_HEIGHT_STEP_METRES = 25;
export const SIGHT_HEIGHT_MAX_BONUS = 4;
const RING = 10;

/** Height of the ground at a point of the sketch, by bilinear reading of the grid. */
export function heightAt(map: MapSketch, x: number, y: number): number | undefined {
  const e = map.elevation;
  if (!e || e.heights.length < e.cols * e.rows) return undefined;
  const fx = (Math.max(0, Math.min(100, x)) / 100) * (e.cols - 1);
  const fy = (Math.max(0, Math.min(100, y)) / 100) * (e.rows - 1);
  const c0 = Math.floor(fx);
  const r0 = Math.floor(fy);
  const c1 = Math.min(e.cols - 1, c0 + 1);
  const r1 = Math.min(e.rows - 1, r0 + 1);
  const h = (c: number, r: number) => e.heights[r * e.cols + c]!;
  const tx = fx - c0;
  const ty = fy - r0;
  return h(c0, r0) * (1 - tx) * (1 - ty) + h(c1, r0) * tx * (1 - ty) + h(c0, r1) * (1 - tx) * ty + h(c1, r1) * tx * ty;
}

function inside(points: Array<[number, number]>, x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export function inWood(map: MapSketch, place: Pick<Place, "kind" | "x" | "y">): boolean {
  if (place.kind === "wood") return true;
  return (map.terrain ?? []).some((t) => t.kind === "wood" && t.points.length >= 3 && inside(t.points, place.x, place.y));
}

/** How far the character sees from where he stands. See THE SIGHT RULE. */
export function eyesRadius(map: MapSketch, place: Pick<Place, "kind" | "x" | "y">, night: boolean): number {
  let r = SIGHT_EYES;
  const here = heightAt(map, place.x, place.y);
  if (here !== undefined) {
    let sum = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      sum += heightAt(map, place.x + RING * Math.cos(a), place.y + RING * Math.sin(a))!;
    }
    const above = here - sum / 8;
    r += Math.max(0, Math.min(SIGHT_HEIGHT_MAX_BONUS, above / SIGHT_HEIGHT_STEP_METRES));
  }
  if (inWood(map, place)) r = Math.min(r, SIGHT_WOOD_CAP);
  if (night) r /= 2;
  return round2(r);
}

const MOUNTED = new Set(["horse", "lancers"]);

export function buildSight(input: {
  map: MapSketch;
  here: Place | undefined;
  night: boolean;
  now: string;
  ownForce: ViewUnit[];
  /** Age in hours of each detached unit's last report, by unit id. */
  ownAge: Map<string, number>;
  ownIds: Set<string>;
  beliefs: ViewBelief[];
  knownPlaces: Map<string, Place>;
}): PlayerView["sight"] {
  const out: PlayerView["sight"] = [];
  if (input.here) out.push({ x: input.here.x, y: input.here.y, radius: eyesRadius(input.map, input.here, input.night), kind: "eyes", ageHours: 0, source: "own eyes" });
  for (const u of input.ownForce) {
    if (u.underEye) continue;
    const p = input.knownPlaces.get(u.placeId);
    if (!p) continue;
    const men = u.composition.filter((c) => c.men > 0);
    const scouts = u.posture === "watching" || (men.length > 0 && u.guns === 0 && men.every((c) => MOUNTED.has(c.arm)));
    out.push({ x: p.x, y: p.y, radius: scouts ? SIGHT_SCOUTS : SIGHT_OWN, kind: "own", ageHours: input.ownAge.get(u.id) ?? 0, source: u.name });
  }
  for (const b of input.beliefs) {
    if (b.subject.kind !== "unit" || b.placeId === undefined) continue;
    if (b.subject.id !== undefined && input.ownIds.has(b.subject.id)) continue;
    if (b.state !== "current" || b.stale || b.basis === "inferred") continue;
    const p = input.knownPlaces.get(b.placeId);
    if (!p) continue;
    out.push({ x: p.x, y: p.y, radius: SIGHT_REPORT, kind: "report", ageHours: b.ageHours, source: b.source });
  }
  return out;
}

/* ───────────── the operational sheet ───────────── */

const RANK: Record<Confidence, number> = { certain: 0, probable: 1, guess: 2, rumour: 3 };

/** "20 minutes", "1 hour", "8 hours", "2 days". */
export function ageText(hours: number): string {
  if (hours < 1) {
    const m = Math.max(0, Math.round(hours * 60));
    return `${m} minute${m === 1 ? "" : "s"}`;
  }
  if (hours < 48) {
    const h = Math.round(hours);
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const d = Math.round(hours / 24);
  return `${d} days`;
}

function estimateText(b: ViewBelief): string | undefined {
  if (!b.strength) return undefined;
  return b.strength.low === b.strength.high ? commas(b.strength.best) : `about ${commas(b.strength.best)}`;
}

/**
 * A force that stands for units on the tactical sheet is shown exactly as surely as the character
 * holds those units: certainty is the weakest confidence among his live beliefs about them
 * ("rumour" when he has none), the age and source are those of his freshest belief, and the
 * strength is that belief's estimate when it carries one. A unit of his own that is under his eye
 * counts as certain and seen now. The true unit is never read: this function is not given it.
 */
function tiedForce(f: TheatreForce, beliefs: ViewBelief[], underEye: Map<string, string>): TheatreForce {
  const ids = new Set(f.tacticalUnitIds);
  const about = beliefs.filter((b) => b.subject.kind === "unit" && b.subject.id !== undefined && ids.has(b.subject.id) && !underEye.has(b.subject.id));
  const eyed = f.tacticalUnitIds.filter((id) => underEye.has(id));
  if (about.length === 0 && eyed.length === 0) return { ...f, certainty: "rumour", asOfText: "no report of his own" };
  let certainty: Confidence = "certain";
  for (const b of about) if (RANK[b.confidence] > RANK[certainty]) certainty = b.confidence;
  if (eyed.length) return { ...f, certainty, asOfText: "under his own eye now", strengthText: underEye.get(eyed[0]!)! };
  const freshest = about.reduce((a, b) => (b.observedAt > a.observedAt ? b : a));
  const by = freshest.source.trim();
  let asOfText: string;
  if (freshest.state === "lost") asOfText = `lost track of; last word ${ageText(freshest.ageHours)} ago${by ? `, from ${by}` : ""}`;
  else if (freshest.basis === "saw" && /^own eyes$/i.test(by)) asOfText = `seen ${ageText(freshest.ageHours)} ago with his own eyes`;
  else asOfText = `${freshest.basis === "inferred" ? "reckoned" : "reported"} ${ageText(freshest.ageHours)} ago${by ? ` by ${by}` : ""}`;
  if (freshest.state !== "lost" && freshest.stale) asOfText += ", now stale";
  const st = estimateText(freshest);
  return { ...f, certainty, asOfText, ...(st !== undefined ? { strengthText: st } : {}) };
}

/** The operational sheet as the character may see it. Forces not tied to tactical units pass through untouched. */
export function theatreForView(theatre: Theatre, beliefs: ViewBelief[], ownForce: ViewUnit[], describe: (u: ViewUnit) => string): Theatre {
  const underEye = new Map(ownForce.filter((u) => u.underEye).map((u) => [u.id, describe(u)]));
  return { ...theatre, forces: theatre.forces.map((f) => ((f.tacticalUnitIds ?? []).length ? tiedForce(f, beliefs, underEye) : f)) };
}
