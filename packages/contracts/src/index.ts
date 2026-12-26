/**
 * Shared contracts. Every package builds against this file and nothing else.
 *
 * The one rule that matters: there are two worlds.
 *   - `World` is the hidden truth. Only the engine, the store, the referee role and the
 *     explicit "reveal" route may touch it.
 *   - `PlayerView` is what the player's character knows, suspects or could learn. The
 *     interpreter, narrator and ask roles, and the browser, only ever receive this.
 * `PlayerView` has no field that carries truth the character lacks. Keep it that way.
 */
import { z } from "zod";

/* ───────────── basics ───────────── */

/** Game time, local, minute precision: "1811-03-27T15:00". Compare as strings. */
export const GameTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
export type GameTime = z.infer<typeof GameTime>;

export const Side = z.enum(["allied", "french", "neutral"]);
export type Side = z.infer<typeof Side>;

export const Confidence = z.enum(["certain", "probable", "guess", "rumour"]);
export type Confidence = z.infer<typeof Confidence>;

export const Basis = z.enum(["saw", "told", "inferred"]);
export type Basis = z.infer<typeof Basis>;

export const Arm = z.enum(["rifles", "infantry", "horse", "lancers", "gunners", "staff", "mixed"]);
export type Arm = z.infer<typeof Arm>;

export const Estimate = z.object({ low: z.number().int(), best: z.number().int(), high: z.number().int() });
export type Estimate = z.infer<typeof Estimate>;

/* ───────────── map ───────────── */

export const Place = z.object({
  id: z.string(),
  name: z.string(),
  /** Schematic coordinates, 0..100 on both axes, north at the top. Not to scale. */
  x: z.number(),
  y: z.number(),
  kind: z.enum(["town", "village", "ford", "bridge", "wood", "ridge", "camp", "hq", "area"]),
  /** Which bank of the main river it is on, where that matters. */
  bank: z.enum(["east", "west", "none"]).default("none"),
  /** True for places made up for the campaign rather than taken from a source. */
  invented: z.boolean().default(false),
  /** Does the player's character know this place exists? Unknown places never reach the view. */
  knownToPlayer: z.boolean().default(true),
  note: z.string().optional(),
});
export type Place = z.infer<typeof Place>;

export const Crossing = z.object({ foot: z.boolean(), horse: z.boolean(), guns: z.boolean(), note: z.string().optional() });
export type Crossing = z.infer<typeof Crossing>;

export const Route = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  miles: z.number(),
  kind: z.enum(["road", "track", "cross_country"]),
  /** Present when the route crosses the river. Says which arms can use it. */
  crossing: Crossing.optional(),
  /**
   * The line the road really takes between its two places, as waypoints on the 0..100 grid
   * (ends not included). Roads wind: they follow valleys, climb spurs, turn at fords.
   * Absent = drawn straight. Drawing only; `miles` is what the rules use.
   */
  path: z.array(z.tuple([z.number(), z.number()])).optional(),
  /**
   * What the character believes about the crossing, when that differs from the truth
   * (for example a ford that has changed out of his sight). Absent = he knows the true state.
   * The view shows this in place of `crossing` and never carries the field itself.
   */
  knownCrossing: Crossing.optional(),
  knownToPlayer: z.boolean().default(true),
});
export type Route = z.infer<typeof Route>;

export const MapSketch = z.object({
  title: z.string(),
  /** Shown on the map: "Sketch, not to scale". */
  caveat: z.string(),
  rivers: z.array(z.object({ id: z.string(), name: z.string(), points: z.array(z.tuple([z.number(), z.number()])) })),
  labels: z.array(z.object({ text: z.string(), x: z.number(), y: z.number() })).default([]),
  /**
   * The lie of the land, as the character knows it: high ground, ridges, woods, valleys, marsh.
   * Drawn under everything else so the map reads as country, not as a diagram.
   * Areas are closed outlines; ridges and valleys are lines along the crest or the floor.
   */
  terrain: z
    .array(
      z.object({
        id: z.string(),
        kind: z.enum(["high_ground", "hills", "ridge", "valley", "wood", "marsh", "plain", "stream"]),
        name: z.string().optional(),
        /** Same 0..100 grid as places. */
        points: z.array(z.tuple([z.number(), z.number()])).min(2),
        /** 1 low rolling ground .. 3 steep or high. Only for high_ground, hills and ridge. */
        relief: z.number().int().min(1).max(3).default(1),
        /** What it means for movement or sight, in a few words: "steep, no guns", "dense oak, hides a brigade". */
        note: z.string().optional(),
        invented: z.boolean().default(false),
      }),
    )
    .default([]),
  /**
   * Continuous height of the ground over the whole sheet, so the map can show relief everywhere:
   * shading, contour lines, spot heights. A grid of `cols` by `rows` heights in metres, row by row
   * from the north-west corner; column 0 is x = 0, the last column x = 100, likewise rows for y.
   * It must agree with `terrain`, the rivers and the places (rivers lie in valleys, ridges stand up).
   */
  elevation: z
    .object({
      cols: z.number().int().min(8).max(160),
      rows: z.number().int().min(8).max(160),
      heights: z.array(z.number()),
      /** Shown on the map: how far the ground is surveyed and how far drawn for the sketch. */
      caveat: z.string(),
      /** Named summits and low points worth marking, with their heights. */
      spots: z.array(z.object({ name: z.string().optional(), x: z.number(), y: z.number(), metres: z.number() })).default([]),
    })
    .optional(),
});
export type MapSketch = z.infer<typeof MapSketch>;

/* ───────────── truth: units, people, facts ───────────── */

export const Component = z.object({ arm: Arm, men: z.number().int().nonnegative(), guns: z.number().int().nonnegative().default(0) });
export type Component = z.infer<typeof Component>;

export const Posture = z.enum(["hidden", "camped", "marching", "deployed", "watching", "crossing", "resting", "routed"]);
export type Posture = z.infer<typeof Posture>;

/** How big a formation is, for the symbol it is drawn with. */
export const Echelon = z.enum(["army", "corps", "division", "brigade", "detachment", "garrison", "irregulars"]);
export type Echelon = z.infer<typeof Echelon>;
export const Branch = z.enum(["infantry", "cavalry", "artillery", "mixed"]);
export type Branch = z.infer<typeof Branch>;

export const Unit = z.object({
  id: z.string(),
  name: z.string(),
  side: Side,
  /** Absent = reckoned from its numbers. Set it for garrisons, irregulars, or a formation whose rank its numbers hide. */
  echelon: Echelon.optional(),
  commanderId: z.string().optional(),
  /** Under the player's command. */
  playerCommand: z.boolean().default(false),
  composition: z.array(Component),
  /** A unit is always somewhere. Never null. */
  placeId: z.string(),
  positionNote: z.string().optional(),
  posture: Posture,
  /** 0 fresh .. 3 spent */
  fatigue: z.number().int().min(0).max(3).default(0),
  ammoPct: z.number().min(0).max(100).default(100),
  foodDays: z.number().min(0).default(3),
  /** Hidden: what this unit's commander currently intends. Enemy units especially. */
  intent: z.string().optional(),
  /** Hidden: what this unit's commander believes about the player's force. */
  believes: z.array(z.string()).default([]),
});
export type Unit = z.infer<typeof Unit>;

export const Person = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  side: Side,
  placeId: z.string(),
  unitId: z.string().optional(),
  status: z.enum(["well", "wounded", "dead", "captured", "missing"]).default("well"),
  invented: z.boolean().default(false),
  knownToPlayer: z.boolean().default(true),
  /** Player-safe description. */
  note: z.string().optional(),
  /** Hidden: aims and private views. Never reaches the view. */
  hiddenNote: z.string().optional(),
});
export type Person = z.infer<typeof Person>;

/** Hidden truth that is not a unit, place or person. */
export const Fact = z.object({
  id: z.string(),
  statement: z.string(),
  /** "unset" facts must be fixed by the referee before they affect a result. */
  status: z.enum(["fixed", "unset"]),
  /** Distinctive words that must never appear in player-facing text while this fact is hidden. */
  leakMarkers: z.array(z.string()).default([]),
  /** Set when the player's character has learned it (then it is no longer a leak). */
  learnedAt: GameTime.optional(),
});
export type Fact = z.infer<typeof Fact>;

/* ───────────── belief: what the character knows ───────────── */

export const BeliefSubject = z.object({ kind: z.enum(["unit", "person", "place", "route", "matter"]), id: z.string().optional() });
export type BeliefSubject = z.infer<typeof BeliefSubject>;

export const Belief = z.object({
  id: z.string(),
  holder: z.string(), // person id; "charles" in this campaign
  subject: BeliefSubject,
  /** One plain sentence, in the holder's terms. */
  statement: z.string(),
  /** Where the holder thinks the subject is, if the belief is about position. */
  placeId: z.string().optional(),
  strength: Estimate.optional(),
  confidence: Confidence,
  basis: Basis,
  /** Who or what it came from: "own eyes", "scouts on the ridge", "captured letters". */
  source: z.string(),
  observedAt: GameTime,
  learnedAt: GameTime,
  /** Hours after which the belief counts as stale. Positions go stale fast; terrain slowly. */
  staleAfterHours: z.number().default(12),
  supersededBy: z.string().optional(),
  /** "lost" = the holder knows he has lost track of the subject. */
  state: z.enum(["current", "lost"]).default("current"),
});
export type Belief = z.infer<typeof Belief>;

export const Letter = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  writtenAt: GameTime,
  dueAt: GameTime,
  arrivedAt: GameTime.optional(),
  status: z.enum(["in_transit", "arrived", "lost", "captured"]),
  summary: z.string(),
  body: z.string(),
});
export type Letter = z.infer<typeof Letter>;

export const Intent = z.object({
  from: z.string(),
  givenAt: GameTime,
  headline: z.string(),
  points: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

/* ───────────── the wider pictures ─────────────
 * Three levels, each its own sheet:
 *   tactical    = the sketch map above: the ground the character stands on, under fog of war.
 *   operational = `Theatre`: the campaign as a whole, armies and where they are heading. Drawn openly,
 *                 as an informed officer would understand it; fog only on forces that bear on the
 *                 character's present decisions.
 *   strategic   = `Strategic`: the war and its politics, and how this timeline differs from real history.
 * Both wider pictures hold only what the player may know. They are campaign content, kept up to date
 * by the referee through effects, and they never carry hidden truth.
 */
export const GeoPoint = z.tuple([z.number(), z.number()]); // [longitude, latitude], degrees
export type GeoPoint = z.infer<typeof GeoPoint>;

export const GeoBounds = z.object({ west: z.number(), south: z.number(), east: z.number(), north: z.number() });
export type GeoBounds = z.infer<typeof GeoBounds>;

export const TheatreForce = z.object({
  id: z.string(),
  name: z.string(),
  side: Side,
  commander: z.string().optional(),
  strengthText: z.string(), // "about 45,000"
  lon: z.number(),
  lat: z.number(),
  stance: z.enum(["advancing", "retreating", "besieging", "besieged", "holding", "garrison", "forming", "raiding"]),
  /** The line of its march or intended march, from where it stands onwards. Drawn as an arrow. */
  heading: z.array(GeoPoint).default([]),
  /** One or two plain sentences: what it is doing and why it matters. */
  note: z.string(),
  /**
   * Tactical units this force stands for, when it bears on the character's present decisions.
   * For such a force the view takes its certainty and age from the character's own beliefs
   * about those units, so the operational sheet can never show more than the tactical one.
   */
  tacticalUnitIds: z.array(z.string()).default([]),
  /** How sure the picture is. Open knowledge of the war is "certain" or "probable". */
  certainty: Confidence.default("probable"),
  /** Filled in by the view for forces tied to tactical units: "reported 8 hours ago by scouts". */
  asOfText: z.string().optional(),
  /**
   * both    = drawn on the whole sheet and, if it lies inside it, on the enlarged inset.
   * theatre = whole sheet only: an army drawn as one block there while its corps are drawn in the inset.
   * inset   = inset only: too close to its neighbours to read on the whole sheet (the corps of one
   *           army, the character's own brigade, a garrison beside a field force).
   */
  scale: z.enum(["both", "theatre", "inset"]).default("both"),
  echelon: Echelon.default("corps"),
  branch: Branch.default("infantry"),
});
export type TheatreForce = z.infer<typeof TheatreForce>;

export const Theatre = z.object({
  title: z.string(),
  asOf: GameTime,
  caveat: z.string(),
  bounds: GeoBounds,
  /** Coastline and frontier as open or closed lines; rivers by name. Real geography. */
  coast: z.array(z.array(GeoPoint)),
  borders: z.array(z.object({ name: z.string(), points: z.array(GeoPoint) })).default([]),
  rivers: z.array(z.object({ name: z.string(), points: z.array(GeoPoint) })).default([]),
  /** Height of the ground over `bounds`, row by row from the north-west corner, metres; sea is 0 or below. */
  relief: z.object({ cols: z.number().int(), rows: z.number().int(), heights: z.array(z.number()), credit: z.string() }).optional(),
  /** Mountain ranges and regions, as labels. */
  labels: z.array(z.object({ text: z.string(), lon: z.number(), lat: z.number(), kind: z.enum(["range", "region", "sea", "country"]) })).default([]),
  places: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      lon: z.number(),
      lat: z.number(),
      kind: z.enum(["capital", "city", "fortress", "port", "town", "pass"]),
      held: z.enum(["allied", "french", "neutral", "contested"]),
      note: z.string().optional(),
    }),
  ),
  roads: z.array(z.object({ name: z.string().optional(), points: z.array(GeoPoint) })).default([]),
  forces: z.array(TheatreForce),
  /** Where the tactical sheet lies on this one. */
  focus: z.object({ lon: z.number(), lat: z.number(), label: z.string() }),
  /** An enlarged window on the crowded part of the sheet, where "inset" forces are drawn. */
  inset: z.object({
    title: z.string(),
    bounds: GeoBounds,
    /** Finer heights over the inset's own bounds, in the same form as the sheet's relief. */
    relief: z.object({ cols: z.number().int(), rows: z.number().int(), heights: z.array(z.number()) }).optional(),
  }).optional(),
});
export type Theatre = z.infer<typeof Theatre>;

export const Divergence = z.object({
  id: z.string(),
  /** "June 1806", "1808 to 1809". Free text, so ranges read naturally. */
  when: z.string(),
  /** For ordering: the first date it applies to. */
  sortDate: GameTime,
  topic: z.string(),
  /** What really happened (OTL). Only up to the campaign's present date: no later history. */
  otl: z.string(),
  /** What happened in this timeline (ITTL). */
  ittl: z.string(),
  consequence: z.string().optional(),
  /** settled = the player ruled it. played = a result he played on from. estimate = numbers are rough. */
  basis: z.enum(["settled", "played", "estimate"]),
});
export type Divergence = z.infer<typeof Divergence>;

export const Strategic = z.object({
  asOf: GameTime,
  headline: z.string(),
  /** Short markdown: the state of the war as a well-informed person of the day would put it. */
  summary: z.string(),
  fronts: z.array(z.object({ id: z.string(), name: z.string(), situation: z.string(), tide: z.enum(["allied", "french", "even", "quiet"]) })),
  /** The political picture, place by place: London, Paris, Lisbon, Cádiz and so on. */
  politics: z.array(z.object({ id: z.string(), place: z.string(), title: z.string(), text: z.string() })),
  /** The great powers and where each stands, for a small map of Europe. */
  powers: z.array(z.object({ id: z.string(), name: z.string(), lon: z.number(), lat: z.number(), stance: z.enum(["french_empire", "french_ally", "at_war_with_france", "neutral", "occupied", "in_revolt"]), note: z.string() })),
  /** Outline of Europe for that small map. Real geography. */
  europe: z
    .object({
      bounds: GeoBounds,
      coast: z.array(z.array(GeoPoint)),
      /** Lands to shade by the stance of the power that holds them. Modern outlines stand in for the borders of the day. */
      lands: z.array(z.object({ name: z.string(), powerId: z.string().optional(), rings: z.array(z.array(GeoPoint)) })).default([]),
      /** Where the borders come from, shown under the map. */
      credit: z.string().optional(),
    })
    .optional(),
  /** How this timeline differs from real history, oldest first. Out-of-character knowledge, shown as such. */
  divergences: z.array(Divergence),
  /** What to watch next, as the character's circle would see it. */
  watch: z.array(z.string()).default([]),
});
export type Strategic = z.infer<typeof Strategic>;

/* ───────────── the world (hidden truth) ───────────── */

export const World = z.object({
  campaignId: z.string(),
  campaignName: z.string(),
  /** Bumped by the store on every commit. */
  version: z.number().int().default(0),
  now: GameTime,
  sunset: z.string().regex(/^\d{2}:\d{2}$/),
  sunrise: z.string().regex(/^\d{2}:\d{2}$/),
  player: z.object({ personId: z.string(), placeId: z.string(), unitId: z.string().optional() }),
  map: MapSketch,
  places: z.array(Place),
  routes: z.array(Route),
  units: z.array(Unit),
  people: z.array(Person),
  facts: z.array(Fact),
  beliefs: z.array(Belief),
  letters: z.array(Letter),
  intent: Intent,
  standingOrders: z.array(z.string()).default([]),
  /** The operational picture. Player-safe by construction. */
  theatre: Theatre.optional(),
  /** The strategic picture. Player-safe by construction. */
  strategic: Strategic.optional(),
  /** Player-safe background: who Charles is, the story so far in brief, the house rules of tone. */
  background: z.string(),
  /** Hidden background for the referee only. */
  hiddenBackground: z.string().default(""),
});
export type World = z.infer<typeof World>;

/* ───────────── the player's view ───────────── */

export const MarkerKind = z.enum(["own", "own_detached", "seen", "reported", "stale", "lost"]);
export type MarkerKind = z.infer<typeof MarkerKind>;

export const MapMarker = z.object({
  id: z.string(),
  label: z.string(),
  side: Side,
  kind: MarkerKind,
  placeId: z.string(),
  x: z.number(),
  y: z.number(),
  strengthText: z.string().optional(), // "about 9,500", "430 rifles, 590 horse, 4 guns"
  ageHours: z.number(),
  source: z.string(),
  confidence: Confidence,
  /**
   * How firmly the character holds this, for drawing the fog:
   *   clear   = seen or certain, and fresh.
   *   likely  = probable, or certain but ageing.
   *   unknown = a guess, a rumour, stale, or lost.
   */
  tier: z.enum(["clear", "likely", "unknown"]).default("likely"),
  /** For stale markers: how far the subject could have moved since, in schematic units. */
  driftRadius: z.number().default(0),
  /**
   * Where the subject could have got to since the last word of it, as closed outlines on the 0..100 grid.
   * It widens with every hour, runs out along the roads, and hardly at all over steep or wooded ground;
   * the bigger the formation, the more it is tied to the roads. Reckoned only from ground the character knows.
   */
  driftArea: z.array(z.array(z.tuple([z.number(), z.number()]))).default([]),
  /** Rank and arm as the character understands them, for the symbol. */
  echelon: Echelon.default("brigade"),
  branch: Branch.default("infantry"),
});
export type MapMarker = z.infer<typeof MapMarker>;

export const ViewUnit = z.object({
  id: z.string(),
  name: z.string(),
  commander: z.string().optional(),
  /** Exact when under the character's eye; otherwise as last reported. */
  composition: z.array(Component),
  totalMen: z.number().int(),
  guns: z.number().int(),
  placeId: z.string(),
  placeName: z.string(),
  positionNote: z.string().optional(),
  posture: Posture,
  fatigue: z.number().int(),
  ammoPct: z.number(),
  foodDays: z.number(),
  underEye: z.boolean(),
  /** When not under his eye: age of the last report. */
  asOf: GameTime,
});
export type ViewUnit = z.infer<typeof ViewUnit>;

export const ViewBelief = Belief.omit({ holder: true, supersededBy: true }).extend({
  ageHours: z.number(),
  stale: z.boolean(),
  placeName: z.string().optional(),
});
export type ViewBelief = z.infer<typeof ViewBelief>;

export const ViewPerson = z.object({ id: z.string(), name: z.string(), role: z.string(), side: Side, where: z.string(), status: z.string(), note: z.string().optional() });
export type ViewPerson = z.infer<typeof ViewPerson>;

export const PlayerView = z.object({
  campaignName: z.string(),
  now: GameTime,
  /** "Wednesday 27 March 1811, 3 pm" */
  nowText: z.string(),
  hoursOfDaylightLeft: z.number(),
  character: z.object({ name: z.string(), placeId: z.string(), placeName: z.string(), with: z.string().optional() }),
  intent: Intent,
  standingOrders: z.array(z.string()),
  ownForce: z.array(ViewUnit),
  beliefs: z.array(ViewBelief),
  people: z.array(ViewPerson),
  /** Only letters that have arrived for the character. */
  letters: z.array(Letter),
  map: MapSketch,
  places: z.array(Place),
  routes: z.array(Route),
  markers: z.array(MapMarker),
  /**
   * Fog of war on the tactical sheet: the patches of ground the character has eyes on or fresh word of.
   * Everything outside them is unwatched. Built by code from his own units and his beliefs.
   */
  sight: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        radius: z.number(),
        /** eyes = where he stands. own = his units elsewhere, by their last report. report = where something was seen. */
        kind: z.enum(["eyes", "own", "report"]),
        ageHours: z.number(),
        source: z.string(),
      }),
    )
    .default([]),
  theatre: Theatre.optional(),
  strategic: Strategic.optional(),
  background: z.string(),
});
export type PlayerView = z.infer<typeof PlayerView>;

/* ───────────── role outputs ───────────── */

export const Option = z.object({
  key: z.enum(["A", "B", "C", "D", "E", "F"]),
  title: z.string(),
  plan: z.string(),
  gain: z.string(),
  risk: z.string(),
});
export type Option = z.infer<typeof Option>;

/** What the narrator hands the player at the start of a turn. Built from PlayerView only. */
export const Situation = z.object({
  headline: z.string(),
  /** Two or three sentences: where we are and why, for someone returning after a day. */
  recap: z.string(),
  /** The scene, in short markdown. Dialogue allowed. No tables. */
  scene: z.string(),
  knows: z.array(z.string()),
  suspects: z.array(z.string()),
  unknown: z.array(z.string()),
  /** About five. Realistic, distinct, within the commander's intent. */
  options: z.array(Option).min(3).max(6),
  recommendation: z.object({ key: z.string(), speaker: z.string(), why: z.string() }).optional(),
});
export type Situation = z.infer<typeof Situation>;

export const OrderTask = z.object({ who: z.string(), what: z.string(), where: z.string().optional(), when: z.string().optional(), condition: z.string().optional() });
export type OrderTask = z.infer<typeof OrderTask>;

/** The interpreter's reading of the player's order. Built from PlayerView only. */
export const ReadBack = z.object({
  /** The whole order in one line, as a staff officer would repeat it. */
  restated: z.string(),
  tasks: z.array(OrderTask),
  /** Where the character himself will be. */
  characterLocation: z.string(),
  assumptions: z.array(z.string()),
  /** At most one question, and only if the answer would change the result. */
  question: z.string().optional(),
  /** One warning from a named subordinate, drawn only from what the character knows. */
  warning: z.object({ speaker: z.string(), text: z.string() }).optional(),
});
export type ReadBack = z.infer<typeof ReadBack>;

export const ConfirmedOrder = z.object({
  revision: z.number().int(),
  rawText: z.string(),
  readBack: ReadBack,
  confirmedAt: GameTime,
});
export type ConfirmedOrder = z.infer<typeof ConfirmedOrder>;

/* ───────────── effects: the only way the world changes ───────────── */

const Observation = z.object({
  subject: BeliefSubject,
  statement: z.string(),
  placeId: z.string().optional(),
  strength: Estimate.optional(),
  confidence: Confidence,
  basis: Basis,
  source: z.string(),
  /** Hours before "now" (after the turn) that the thing was observed. 0 = just now. */
  observedHoursAgo: z.number().min(0).default(0),
  staleAfterHours: z.number().default(12),
});

export const Effect = z.discriminatedUnion("type", [
  z.object({ type: z.literal("move_unit"), unitId: z.string(), toPlaceId: z.string(), posture: Posture.optional(), positionNote: z.string().optional() }),
  z.object({ type: z.literal("detach"), fromUnitId: z.string(), newUnitId: z.string(), name: z.string(), composition: z.array(Component), toPlaceId: z.string(), posture: Posture, commanderId: z.string().optional() }),
  z.object({ type: z.literal("merge"), unitId: z.string(), intoUnitId: z.string() }),
  z.object({ type: z.literal("apply_loss"), unitId: z.string(), arm: Arm, men: z.number().int().nonnegative(), guns: z.number().int().nonnegative().default(0), cause: z.string() }),
  z.object({ type: z.literal("set_unit"), unitId: z.string(), posture: Posture.optional(), fatigue: z.number().int().min(0).max(3).optional(), ammoPct: z.number().min(0).max(100).optional(), foodDays: z.number().min(0).optional(), intent: z.string().optional(), believes: z.array(z.string()).optional(), positionNote: z.string().optional() }),
  z.object({ type: z.literal("set_person"), personId: z.string(), status: Person.shape.status.optional(), placeId: z.string().optional(), unitId: z.string().optional() }),
  z.object({ type: z.literal("move_player"), toPlaceId: z.string(), unitId: z.string().optional() }),
  /** The character learns something. This is the only effect that creates a belief. */
  z.object({ type: z.literal("observe") }).extend(Observation.shape),
  /** The character knows he has lost track of something. */
  z.object({ type: z.literal("lose_track"), subject: BeliefSubject, statement: z.string() }),
  /** Hidden truth is fixed or added. Never shown to the player. */
  z.object({ type: z.literal("set_fact"), factId: z.string().optional(), statement: z.string(), leakMarkers: z.array(z.string()).default([]) }),
  z.object({ type: z.literal("send_letter"), from: z.string(), to: z.string(), summary: z.string(), body: z.string(), etaHours: z.number().positive() }),
  z.object({ type: z.literal("set_intent"), headline: z.string(), points: z.array(z.string()), from: z.string() }),
  z.object({ type: z.literal("reveal_place"), placeId: z.string() }),
  z.object({ type: z.literal("reveal_route"), routeId: z.string() }),
  z.object({ type: z.literal("set_crossing"), routeId: z.string(), crossing: Crossing }),
  /**
   * The wider pictures change. All three are shown to the player, so they may hold only what the
   * character's side would know by now (news travels), never hidden truth; not allowed in sealed checks.
   */
  z.object({
    type: z.literal("update_theatre_force"),
    forceId: z.string(),
    /** Present with a new id to add a force; absent fields are left as they are. */
    name: z.string().optional(),
    side: Side.optional(),
    commander: z.string().optional(),
    strengthText: z.string().optional(),
    lon: z.number().optional(),
    lat: z.number().optional(),
    stance: TheatreForce.shape.stance.optional(),
    heading: z.array(GeoPoint).optional(),
    note: z.string().optional(),
    certainty: Confidence.optional(),
    echelon: Echelon.optional(),
    branch: Branch.optional(),
    /** True to take the force off the sheet (destroyed, merged, gone from the theatre). */
    remove: z.boolean().default(false),
  }),
  z.object({ type: z.literal("set_theatre_place"), placeId: z.string(), held: z.enum(["allied", "french", "neutral", "contested"]), note: z.string().optional() }),
  z.object({
    type: z.literal("update_strategic"),
    headline: z.string().optional(),
    summary: z.string().optional(),
    /** Fronts and politics entries are replaced by id, or added when the id is new. */
    fronts: z.array(Strategic.shape.fronts.element).default([]),
    politics: z.array(Strategic.shape.politics.element).default([]),
    watch: z.array(z.string()).optional(),
  }),
  /** Records a new difference from real history, or corrects one by id. */
  z.object({ type: z.literal("note_divergence"), divergence: Divergence }),
]);
export type Effect = z.infer<typeof Effect>;

export const OddsBase = z.union([z.literal(25), z.literal(40), z.literal(55), z.literal(70), z.literal(85)]);

export const Check = z.object({
  id: z.string(),
  /** Player-safe name for open checks. For sealed checks the name is never shown. */
  name: z.string(),
  /** "sealed" = the character could not observe this test or its result. */
  visibility: z.enum(["open", "sealed"]),
  base: OddsBase,
  factors: z.array(z.object({ label: z.string(), mod: z.number().int().min(-15).max(15) })).max(4),
  /** Effects fixed before any dice are thrown, for both results. */
  onPass: z.array(Effect),
  onFail: z.array(Effect),
  /** Open checks only: one player-safe line for each result. */
  passLine: z.string().optional(),
  failLine: z.string().optional(),
  /** Run this check only if another check passed or failed. */
  onlyIf: z.object({ checkId: z.string(), result: z.enum(["pass", "fail"]) }).optional(),
});
export type Check = z.infer<typeof Check>;

/** The referee's adjudication. Sees the truth. Decides nothing by itself: code validates, rolls and commits. */
export const RefereePlan = z.object({
  /** One paragraph of reasoning for the hidden log. */
  reasoning: z.string(),
  /** How much game time the order consumes before the next decision point. */
  elapsedMinutes: z.number().int().positive().max(60 * 24 * 14),
  /** Hidden facts fixed now, before dice, so results cannot be invented afterwards. */
  fixFacts: z.array(z.object({ factId: z.string().optional(), statement: z.string(), leakMarkers: z.array(z.string()).default([]) })).default([]),
  /** Effects that happen whatever the dice say. */
  always: z.array(Effect),
  checks: z.array(Check).max(5),
  /** Why play stops here: what now needs the character's decision. Player-safe. */
  stopsBecause: z.string(),
  /**
   * Things the referee had to guess for want of a source (ground, real dispositions, period practice).
   * The app looks them up after the turn and files the notes for later turns. Plain questions, at most three.
   */
  researchRequests: z.array(z.string()).max(3).default([]),
});
export type RefereePlan = z.infer<typeof RefereePlan>;

export const Roll = z.object({
  checkId: z.string(),
  name: z.string(),
  visibility: z.enum(["open", "sealed"]),
  odds: z.number().int(),
  factors: z.array(z.object({ label: z.string(), mod: z.number().int() })),
  /** 1..100. Passes when roll <= odds. */
  roll: z.number().int(),
  pass: z.boolean(),
  skipped: z.boolean().default(false),
  line: z.string().optional(),
});
export type Roll = z.infer<typeof Roll>;

/** What the player may see of the dice. Sealed rolls appear only as a count. */
export const PublicRolls = z.object({
  open: z.array(Roll.omit({ visibility: true, skipped: true })),
  sealedCount: z.number().int(),
});
export type PublicRolls = z.infer<typeof PublicRolls>;

/** What the character could observe of a resolved turn. Built by code, never by a model that saw the truth. */
export const PlayerDigest = z.object({
  from: GameTime,
  to: GameTime,
  elapsedText: z.string(),
  rolls: PublicRolls,
  /** Plain lines: own-unit changes he can see, new observations, letters arrived, things he lost track of. */
  lines: z.array(z.string()),
  stopsBecause: z.string(),
});
export type PlayerDigest = z.infer<typeof PlayerDigest>;

/* ───────────── memory and research ─────────────
 * Long memory is a shelf of entries, each for one audience:
 *   player  = what the character lived through or knows. May go to any role.
 *   hidden  = the referee's record: reasoning, sealed rolls, enemy doings. Referee and reveal only.
 *   outside = real-world research, out of character. Referee, reveal, and the out-of-character
 *             answerer; never the narrator or interpreter. Entries marked `spoiler` tell what really
 *             happened after the campaign's present date and are kept from the player unless he asks.
 */
export const MemoryAudience = z.enum(["player", "hidden", "outside"]);
export type MemoryAudience = z.infer<typeof MemoryAudience>;

/** turn = one resolved turn. chapter = a summary that replaces older turns. story = imported history. research = a sourced note. */
export const MemoryKind = z.enum(["turn", "chapter", "story", "research"]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const Source = z.object({ title: z.string(), url: z.string(), quote: z.string().optional() });
export type Source = z.infer<typeof Source>;

export const MemoryEntry = z.object({
  id: z.string(),
  kind: MemoryKind,
  audience: MemoryAudience,
  /** When in the story it belongs (start of the span for chapters). Absent for timeless notes. */
  gameDate: GameTime.optional(),
  title: z.string(),
  text: z.string(),
  /** Names of people, places and units it concerns, lower case, for finding it again. */
  tags: z.array(z.string()).default([]),
  sources: z.array(Source).default([]),
  spoiler: z.boolean().default(false),
  turnSeq: z.number().int().optional(),
  /** Set when a chapter has replaced this entry in everyday use. It is still kept and searchable. */
  foldedInto: z.string().optional(),
  createdAt: z.string(),
});
export type MemoryEntry = z.infer<typeof MemoryEntry>;

/** What a role is handed from the shelf for one call. Built by code; the role never searches by itself. */
export const MemoryPack = z.object({
  /** Chapter summaries, oldest first. */
  chapters: z.array(MemoryEntry),
  /** The last few turns in full, oldest first. */
  recent: z.array(MemoryEntry),
  /** Older entries (turns, story, research) picked because they mention what is in play now. */
  relevant: z.array(MemoryEntry),
});
export type MemoryPack = z.infer<typeof MemoryPack>;

/** What the researcher returns. Every claim that matters carries a source. */
export const ResearchNote = z.object({
  title: z.string(),
  /** The answer in plain words, short. Says plainly what could not be found. */
  answer: z.string(),
  sources: z.array(Source),
  tags: z.array(z.string()).default([]),
  /** True when the answer reveals real events after the campaign's present date in the same theatre. */
  spoiler: z.boolean(),
  /** A spoiler-free version, when one can be given (ground, organisation, period practice). */
  safeAnswer: z.string().optional(),
});
export type ResearchNote = z.infer<typeof ResearchNote>;

/* ───────────── asking ───────────── */

export const AskMode = z.enum(["charles", "outside", "reveal", "research"]);
export type AskMode = z.infer<typeof AskMode>;

export const QAEntry = z.object({
  id: z.string(),
  at: z.string(), // wall-clock ISO
  question: z.string(),
  /** charles = from what he knows. outside = out of character, no hidden truth. reveal = hidden truth shown. */
  mode: AskMode,
  answer: z.string(),
  /** Set when an in-character answer thinks the question really needs stepping outside. */
  suggestOutside: z.boolean().default(false),
  /** Research answers: where it came from. */
  sources: z.array(z.object({ title: z.string(), url: z.string() })).default([]),
  /** Research answers: true when the answer tells what really happened next and could spoil the game. */
  spoiler: z.boolean().default(false),
});
export type QAEntry = z.infer<typeof QAEntry>;

/* ───────────── turns ───────────── */

/**
 * situation → drafted → committed → planned → rolled → narrated
 *   situation: waiting for the player. Asking is free and moves nothing.
 *   drafted:   an order has been read back. Editing makes a new revision. Cancel returns to situation.
 *   committed: the player pressed Commit on a revision. No dice exist before this.
 *   planned:   the referee's plan is validated and stored.
 *   rolled:    dice thrown, world and digest committed in one transaction. Never re-rolled.
 *   narrated:  the next situation exists; a new turn opens in state "situation".
 */
export const TurnState = z.enum(["situation", "drafted", "committed", "planned", "rolled", "narrated"]);
export type TurnState = z.infer<typeof TurnState>;

/** Full turn record, as stored. Contains hidden material (plan, sealed rolls). Server only. */
export const Turn = z.object({
  id: z.string(),
  seq: z.number().int(),
  state: TurnState,
  startedAt: GameTime,
  situation: Situation,
  draft: z.object({ rawText: z.string(), revision: z.number().int(), readBack: ReadBack }).optional(),
  order: ConfirmedOrder.optional(),
  plan: RefereePlan.optional(),
  seed: z.number().int().optional(),
  rolls: z.array(Roll).optional(),
  digest: PlayerDigest.optional(),
  qa: z.array(QAEntry).default([]),
  error: z.object({ stage: z.string(), message: z.string(), retryable: z.boolean() }).optional(),
});
export type Turn = z.infer<typeof Turn>;

/** The turn as the browser may see it. */
export const TurnPublic = Turn.omit({ plan: true, seed: true, rolls: true });
export type TurnPublic = z.infer<typeof TurnPublic>;

/* ───────────── settings and usage ───────────── */

export const ProviderId = z.enum(["anthropic", "openrouter", "custom", "fake"]);
export type ProviderId = z.infer<typeof ProviderId>;

export const ModelRef = z.object({ provider: ProviderId, model: z.string() });
export type ModelRef = z.infer<typeof ModelRef>;

export const RoleName = z.enum(["interpreter", "referee", "narrator", "ask", "reveal", "researcher", "chronicler"]);
export type RoleName = z.infer<typeof RoleName>;

export const Settings = z.object({
  /** Roles left out fall back: researcher → ask's model, chronicler → narrator's. */
  roles: z.partialRecord(RoleName, ModelRef),
  /** Base URL for the "custom" provider: any OpenAI-compatible endpoint, including local ones. */
  customBaseUrl: z.string().optional(),
  budget: z.object({ perTurnUsd: z.number(), perMonthUsd: z.number() }),
});
export type Settings = z.infer<typeof Settings>;

export const SettingsPublic = Settings.extend({
  /** Which providers have a key stored. Keys themselves never leave the server. */
  hasKey: z.record(ProviderId, z.boolean()),
  spentThisMonthUsd: z.number(),
});
export type SettingsPublic = z.infer<typeof SettingsPublic>;

export const Usage = z.object({
  inputTokens: z.number().default(0),
  outputTokens: z.number().default(0),
  cachedInputTokens: z.number().default(0),
  /** Undefined when the model has no known price. */
  costUsd: z.number().optional(),
});
export type Usage = z.infer<typeof Usage>;

export type AgentResult<T> = { value: T; usage: Usage; model: ModelRef; ms: number };

/* ───────────── package interfaces ───────────── */

/**
 * @desk/agents. The swappable game master. Note the types: only `referee` and `reveal`
 * can be handed a World. Everything else is fed a PlayerView and so cannot leak.
 */
export interface GameMaster {
  // `memory` on interpret, narrate and ask must hold only "player" entries (ask may also be given
  // "outside" entries that are not spoilers). The roles check this and refuse otherwise.
  interpret(input: { view: PlayerView; situation: Situation; orderText: string; previous?: ReadBack; memory?: MemoryPack }): Promise<AgentResult<ReadBack>>;
  referee(input: {
    world: World;
    situation: Situation;
    order: ConfirmedOrder;
    /** Hidden log of the last few turns: order, reasoning, all rolls. */
    recent: Array<{ seq: number; order: string; reasoning: string; rolls: Roll[] }>;
    /** Present on a retry: what the engine rejected last time. */
    rejected?: string[];
    /** All three audiences. */
    memory?: MemoryPack;
  }): Promise<AgentResult<RefereePlan>>;
  narrate(
    input: { view: PlayerView; previous: Situation; order: ConfirmedOrder; digest: PlayerDigest; rejected?: string[]; memory?: MemoryPack },
    onSceneDelta?: (text: string) => void,
  ): Promise<AgentResult<Situation>>;
  /** In character, or out of character without hidden truth. The model says which it answered as. */
  ask(input: { view: PlayerView; situation: Situation; question: string; history: QAEntry[]; memory?: MemoryPack }): Promise<AgentResult<{ mode: "charles" | "outside"; answer: string; suggestOutside: boolean }>>;
  /** Out of character with hidden truth. Only on the player's explicit confirmation. */
  reveal(input: { world: World; situation: Situation; question: string; memory?: MemoryPack }): Promise<AgentResult<{ answer: string }>>;
  /**
   * Looks a question up in real sources (the web, the imported story) and returns a sourced note.
   * `setting` says what the campaign is and its present date, so the researcher can tell a spoiler.
   * `known` are notes already on the shelf; `searchStory` lets it consult the imported story.
   * Never given the hidden record.
   */
  research(input: {
    question: string;
    setting: string;
    now: GameTime;
    known: MemoryEntry[];
    searchStory?: (query: string) => MemoryEntry[];
  }): Promise<AgentResult<ResearchNote>>;
  /** Folds older entries of one audience into a chapter. Sees only those entries. */
  summarise(input: { audience: MemoryAudience; entries: MemoryEntry[]; setting: string }): Promise<AgentResult<{ title: string; text: string; tags: string[] }>>;
}

export type GameMasterConfig = {
  settings: Settings;
  /** Returns the API key for a provider, or undefined. Keys are never passed any other way. */
  getKey: (provider: ProviderId) => string | undefined;
};
// @desk/agents exports:
//   createGameMaster(config: GameMasterConfig): GameMaster
//   createFakeGameMaster(): GameMaster            deterministic; lets the app run with no key
//   testConnection(ref: ModelRef, config: GameMasterConfig): Promise<{ ok: boolean; detail: string }>
//   DEFAULT_SETTINGS: Settings

export type Resolution = {
  world: World;
  rolls: Roll[];
  digest: PlayerDigest;
  /** Append-only log entries describing every change, for audit and replay. */
  events: Array<{ type: string; payload: unknown }>;
};
// @desk/engine exports (all pure; no I/O, no model calls, no Date.now):
//   buildPlayerView(world: World): PlayerView
//   oddsFor(check: Check): number                              base + factors, clamped 5..95
//   validatePlan(world: World, plan: RefereePlan): string[]    empty = acceptable
//   resolveTurn(world: World, order: ConfirmedOrder, plan: RefereePlan, seed: number): Resolution
//   publicRolls(rolls: Roll[]): PublicRolls
//   leakCheck(world: World, text: string): string[]            hidden markers found in player-facing text
//   canTransition(from: TurnState, to: TurnState): boolean
//   toPublicTurn(turn: Turn): TurnPublic
//   addMinutes(t: GameTime, minutes: number): GameTime, formatGameTime(t: GameTime): string
//   totalMen(world: World, side?: Side): number                for conservation tests

export interface Store {
  /** Creates the campaign if the file is empty. No-op otherwise. */
  init(world: World, opening: Situation): void;
  world(): World;
  currentTurn(): Turn;
  /** Saves the turn record only (drafts, questions, plan, errors). */
  saveTurn(turn: Turn): void;
  /** One transaction: new world, the turn (now "rolled"), and the events. Fails if expectedVersion is stale. */
  commitResolution(args: { expectedVersion: number; world: World; turn: Turn; events: Array<{ type: string; payload: unknown }> }): void;
  /** One transaction: marks the turn "narrated" and opens the next turn in state "situation". Returns the new turn. */
  openNextTurn(args: { finished: Turn; situation: Situation }): Turn;
  turns(): Turn[];
  settings(): Settings | undefined;
  saveSettings(s: Settings): void;
  recordUsage(args: { role: RoleName; model: ModelRef; usage: Usage; turnSeq: number }): void;
  spentThisMonthUsd(): number;
  /** Copies the database file to the backups folder. Returns the path. */
  backup(label: string): string;
  addMemory(entry: MemoryEntry): void;
  /**
   * Full-text search, best first. Only the audiences asked for are ever returned.
   * Folded entries are included only when `includeFolded` is set.
   */
  searchMemory(args: { query: string; audiences: MemoryAudience[]; kinds?: MemoryKind[]; limit?: number; includeSpoilers?: boolean; includeFolded?: boolean }): MemoryEntry[];
  /** Newest last. */
  listMemory(args: { audiences: MemoryAudience[]; kinds?: MemoryKind[]; includeSpoilers?: boolean; includeFolded?: boolean }): MemoryEntry[];
  /** One transaction: adds the chapter and marks the given entries as folded into it. */
  foldMemory(args: { chapter: MemoryEntry; entryIds: string[] }): void;
  close(): void;
}
// @desk/db exports: openStore(filePath: string): Store
//   buildMemoryPack(store: Store, args: { audiences: MemoryAudience[]; terms: string[]; includeSpoilers?: boolean;
//                   recentTurns?: number; relevantLimit?: number; maxChars?: number }): MemoryPack
//   foldCandidates(store: Store, audience: MemoryAudience, keepRecent?: number, batch?: number): MemoryEntry[]
//                   the oldest unfolded turn entries of that audience once more than keepRecent + batch exist; else []
//
// @desk/engine adds:
//   chronicleEntries(turn: Turn, before: World, after: Resolution, nextHeadline?: string): { player: MemoryEntry; hidden: MemoryEntry }
//                   written by code from the order, the digest (player) and the plan, all rolls and events (hidden)
//   memoryTerms(view: PlayerView, situation: Situation, orderText?: string): string[]
//                   names of the people, places and units in play, for finding older entries
//   settingLine(world: World): string     one player-safe paragraph: what the campaign is, who the character is, the date

// @desk/content exports:
//   openingWorld(): World            the hand-checked position at 15:00 on 27 March 1811
//   openingSituation(): Situation    the decision as it stood in play

/* ───────────── HTTP API (apps/server ↔ apps/web) ─────────────
 * GET  /api/state                     → StateResponse
 * POST /api/ask      {question, mode?: "auto"|"reveal"} → { entry: QAEntry }       never advances time
 * POST /api/orders/draft  {text}      → StateResponse   (turn.state = "drafted", turn.draft set)
 * POST /api/orders/cancel             → StateResponse   (back to "situation")
 * POST /api/orders/commit {revision}  → 202 {ok:true}; progress arrives on the event stream
 * POST /api/turn/retry                → 202 {ok:true}   resumes a turn stopped by an error; never re-rolls
 * GET  /api/events                    → Server-Sent Events, each `data:` a ServerEvent
 * GET  /api/journal                   → { turns: TurnPublic[] }   finished turns, oldest first
 * GET  /api/settings                  → SettingsPublic
 * PUT  /api/settings      Settings    → SettingsPublic
 * PUT  /api/keys          {provider, key} → SettingsPublic
 * POST /api/settings/test ModelRef    → { ok: boolean, detail: string }
 * POST /api/ask {question, mode:"research"} → { entry: QAEntry }   looks it up in real sources; files a note; never advances time.
 *                                        If the note is a spoiler the entry carries the safe answer (or a warning) and spoiler:true;
 *                                        POST /api/notes/:id/open then returns the full note.
 * GET  /api/notes                     → { notes: MemoryEntry[] }  research notes; spoilers come with text withheld ("" and spoiler:true)
 * POST /api/notes/:id/open            → { note: MemoryEntry }     the full text of a spoiler note, on the player's say-so
 * GET  /api/chronicle?q=              → { entries: MemoryEntry[] } the player's own record: chapters, turns and story, searchable
 */
export const StateResponse = z.object({ view: PlayerView, turn: TurnPublic, publicRolls: PublicRolls.optional(), settings: SettingsPublic, busy: z.boolean() });
export type StateResponse = z.infer<typeof StateResponse>;

export const ServerEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stage"), label: z.string() }),
  z.object({ type: z.literal("rolls"), rolls: PublicRolls, digest: PlayerDigest }),
  z.object({ type: z.literal("scene_delta"), text: z.string() }),
  z.object({ type: z.literal("state"), state: StateResponse }),
  z.object({ type: z.literal("error"), stage: z.string(), message: z.string(), retryable: z.boolean() }),
  /** A research note has been filed in the background (asked for by the referee). Player-safe title only. */
  z.object({ type: z.literal("note"), id: z.string(), title: z.string(), spoiler: z.boolean() }),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;
