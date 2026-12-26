/**
 * Built-in mock of the server, used when the URL has ?mock=1.
 * Everything here is sample data for developing and showing the screen. It is not the
 * campaign's real position: the server and @desk/content own that.
 *
 * Scripted behaviour:
 *  - Give orders → a read-back with a warning from Taylor.
 *  - Commit → stages, dice, digest, a streamed scene, then a new situation at 5 pm.
 *  - An order containing the word "fail" stops with an error that Retry clears.
 *  - A question containing "really", "truth" or "actually" suggests stepping outside.
 *  - Look it up → a sourced note after a pause. A question about what "happened", the "battle" or
 *    its "outcome" gives a spoiler: a safe answer, and a full note that must be opened on purpose.
 *  - After a turn is finished, a background note is filed and announced on the event stream.
 */
import type {
  MemoryEntry, ModelRef, PlayerDigest, PlayerView, ProviderId, PublicRolls, QAEntry, ServerEvent, Settings, SettingsPublic, Situation,
  StateResponse, TurnPublic,
} from "@desk/contracts";
import type { Api } from "./api.ts";
import { mockSight, mockStrategic, mockTheatre } from "./mockWider.ts";

const T0 = "1811-03-27T15:00";

/* ---- sample country: a river valley with brooks, a ridge, and high ground with spurs ---- */
type XY = [number, number];
const RIVER: XY[] = [
  [61, 104], [61.6, 100.5], [60, 97], [58.5, 93], [56.2, 90.5], [57, 87], [55, 84], [53, 81.5], [53.8, 78], [52, 75], [51.4, 71], [53.2, 68], [52.6, 65.5], [53.6, 62],
  [51.5, 58.5], [49.3, 56], [49.6, 52.5], [47.8, 49], [49.2, 45], [50.6, 41.5], [49.8, 37.5], [47.5, 34], [47.8, 30.5], [45.5, 27], [44.6, 23],
  [42.6, 19.5], [43, 15], [41, 9], [41.8, 4], [40, -2],
];
/** A brook never runs straight: small bends either side of the line it was sketched on, none at its two ends. */
function wander(run: XY[], seed: number): XY[] {
  const out: XY[] = [];
  const steps = (run.length - 1) * 4;
  for (let k = 0; k <= steps; k++) {
    const f = k / 4, i = Math.min(run.length - 2, Math.floor(f)), t = f - i;
    const a = run[i]!, b = run[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const swing = Math.sin(k * 1.9 + seed) * 0.75 * Math.sin((Math.PI * k) / steps);
    out.push([a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / len) * swing, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * swing]);
  }
  return out;
}
/** Brooks, each from its spring down to the river. */
const BROOKS: Record<string, XY[]> = {
  wood: wander([[78.5, 55.5], [74.5, 59], [68.5, 62.5], [62, 64.5], [56.5, 65.5], [52.6, 65.5]], 1),
  marsh: wander([[20, 65], [26, 68.5], [32, 68], [38, 71.5], [44, 72.5], [48.5, 75.5], [52, 75]], 2),
  fields: wander([[76, 11], [70, 14.5], [64, 14], [58, 18.5], [51, 20], [44.6, 23]], 3),
  mill: wander([[21, 33.5], [27, 31], [33, 33], [39, 30.5], [44, 31.5], [47.8, 30.5]], 4),
  south: wander([[84, 70], [78, 76], [71.5, 79.5], [65, 80], [59, 83.5], [55, 84]], 5),
};
const RIDGE: XY[] = [[73, 27], [75.5, 39], [74.5, 51], [77, 63], [75.5, 75]];

/** A hand-made uncertainty area: a band along a road, widest where the formation was last reported. */
function alongRoad(line: XY[], thin: number, wide: number): XY[] {
  const mid = (line.length - 1) / 2;
  const half = (i: number) => thin + (wide - thin) * Math.max(0, 1 - Math.abs(i - mid) / (mid || 1));
  const left: XY[] = [], right: XY[] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, h = half(i);
    left.push([p[0] + nx * h, p[1] + ny * h]);
    right.push([p[0] - nx * h, p[1] - ny * h]);
  });
  return [...left, ...right.reverse()];
}

function nearRun(run: XY[], x: number, y: number): { d: number; t: number } {
  let d = Infinity, t = 0;
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i]!, b = run[i + 1]!;
    const vx = b[0] - a[0], vy = b[1] - a[1];
    const k = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy || 1)));
    const dd = Math.hypot(a[0] + vx * k - x, a[1] + vy * k - y);
    if (dd < d) { d = dd; t = (i + k) / (run.length - 1); }
  }
  return { d, t };
}
function lattice(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function grid(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const top = lattice(ix, iy) + (lattice(ix + 1, iy) - lattice(ix, iy)) * sx;
  const bot = lattice(ix, iy + 1) + (lattice(ix + 1, iy + 1) - lattice(ix, iy + 1)) * sx;
  return top + (bot - top) * sy;
}
/** Smooth noise 0..1. Three turned copies are mixed so no grain of the lattice shows in the shading. */
function noise(x: number, y: number): number {
  let sum = 0;
  for (const [a, o] of [[0.5, 0], [1.7, 31.4], [2.9, 77.7]] as const) {
    const c = Math.cos(a), s = Math.sin(a);
    sum += grid(x * c - y * s + o, x * s + y * c + o * 1.3);
  }
  return 0.5 + (sum / 3 - 0.5) * 1.6;
}
const bump = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));

/** Height in metres of the sample country at a point of the sheet. The river runs north. */
function sampleHeight(x: number, y: number): number {
  const river = nearRun(RIVER, x, y);
  const bed = 696 + 0.46 * Math.max(0, Math.min(100, y));
  // The valley: a level floor, then sides that rise quickly and ease off on to the upland.
  const out = Math.max(0, river.d - 1.4);
  let up = 118 * (1 - Math.exp(-((out / 9.5) ** 1.35)));
  up += Math.max(0, x - 56) * 1.15 + Math.max(0, 40 - x) * 0.55;
  // High ground and hills.
  up += 175 * bump(x, y, 17, 13, 17, 12) + 60 * bump(x, y, 9, 21, 7, 6) + 55 * bump(x, y, 29, 9, 6, 5);
  up += 185 * bump(x, y, 91, 87, 11, 11) + 95 * bump(x, y, 83, 79, 6.5, 5.5) + 70 * bump(x, y, 97, 74, 5, 6);
  up += 52 * bump(x, y, 18, 46, 5.5, 4.5) + 44 * bump(x, y, 27, 41, 5, 4) + 48 * bump(x, y, 33, 56, 5, 5.5) + 46 * bump(x, y, 19, 58, 5.5, 4.5) + 30 * bump(x, y, 12, 84, 9, 8);
  up += 60 * bump(x, y, 88, 14, 9, 8) + 40 * bump(x, y, 66, 40, 4, 5);
  const ridge = nearRun(RIDGE, x, y);
  up += 78 * Math.exp(-((ridge.d / 3.1) ** 2)) * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, Math.max(0, ridge.t))));
  // Spurs and re-entrants: broken ground on the slopes, none on the valley floor.
  const rough = Math.min(1, up / 70);
  const fold = 1 - Math.abs(2 * noise(x / 6.5 + 3.1, y / 6.5 + 8.7) - 1);
  up += rough * (32 * (fold - 0.55) + 10 * (noise(x / 3.1 + 40, y / 3.1 + 17) - 0.5) + 4 * (noise(x / 1.5 + 9, y / 1.5 + 71) - 0.5) + 34 * (noise(x / 15 + 5, y / 15 + 2) - 0.5));
  up = Math.max(0, up);
  // Each brook cuts its own little valley, deepest near the river.
  for (const run of Object.values(BROOKS)) {
    const b = nearRun(run, x, y);
    up *= 1 - (0.45 + 0.47 * b.t) * Math.exp(-((b.d / 2.6) ** 2));
  }
  return bed + up;
}

function sampleElevation(): NonNullable<PlayerView["map"]["elevation"]> {
  const cols = 160, rows = 160;
  const heights: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) heights.push(Math.round(sampleHeight((c * 100) / (cols - 1), (r * 100) / (rows - 1)) * 10) / 10);
  /** The highest point near a place, so a named summit sits on its own top. */
  const summit = (name: string | undefined, x: number, y: number, reach = 5) => {
    let best = { x, y, h: -Infinity };
    for (let dy = -reach; dy <= reach; dy += 0.5) for (let dx = -reach; dx <= reach; dx += 0.5) {
      const h = sampleHeight(x + dx, y + dy);
      if (h > best.h) best = { x: x + dx, y: y + dy, h };
    }
    return { name, x: best.x, y: best.y, metres: Math.round(best.h) };
  };
  return {
    cols, rows, heights,
    caveat: "Heights are invented for the demonstration",
    spots: [
      summit("Guarda heights", 17, 13), summit("Hills towards Spain", 91, 87), summit("East ridge", 75, 45, 3), summit(undefined, 33, 56, 3),
      summit(undefined, 18, 46, 3), summit(undefined, 88, 14, 4),
      { name: "Upper ford", x: 51.4, y: 71, metres: Math.round(sampleHeight(51.4, 71)) },
      { x: 49.8, y: 37.5, metres: Math.round(sampleHeight(49.8, 37.5)) },
    ],
  };
}
const T1 = "1811-03-27T17:00";

const view0: PlayerView = {
  campaignName: "The Peninsula, 1811",
  now: T0,
  nowText: "Wednesday 27 March 1811, 3 pm",
  hoursOfDaylightLeft: 3.5,
  character: { name: "Charles", placeId: "wood", placeName: "the oak wood, east bank of the Côa", with: "Taylor's brigade" },
  intent: {
    from: "Lord Wellington",
    givenAt: "1811-03-26T20:00",
    headline: "The French out of Portugal, soon and cheaply.",
    points: [
      "Badajoz has fallen. He must be free to go south and help Beresford.",
      "If Reynier is still at Sabugal on the 28th, one blow with the whole army, over a proven ford.",
      "No early attack with half an army, and no great battle.",
      "From Charles: a good ford, warning of any move, and a brigade that has not been found.",
    ],
  },
  standingOrders: ["No fires. No movement by day.", "Sánchez lets French couriers pass."],
  ownForce: [
    {
      id: "brigade", name: "Taylor's brigade", commander: "Colonel Taylor",
      composition: [{ arm: "rifles", men: 430, guns: 0 }, { arm: "horse", men: 640, guns: 0 }, { arm: "gunners", men: 48, guns: 4 }],
      totalMen: 1118, guns: 4, placeId: "wood", placeName: "The oak wood", positionNote: "In the trees, saddled", posture: "hidden",
      fatigue: 1, ammoPct: 90, foodDays: 2, underEye: true, asOf: T0,
    },
    {
      id: "ormsby", name: "Ormsby's ford party", commander: "Captain Ormsby",
      composition: [{ arm: "rifles", men: 12, guns: 0 }],
      totalMen: 12, guns: 0, placeId: "ford", placeName: "Upper ford", posture: "watching",
      fatigue: 2, ammoPct: 100, foodDays: 1, underEye: false, asOf: "1811-03-27T13:00",
    },
    {
      id: "sanchez", name: "Sánchez's lancers", commander: "Don Julián Sánchez",
      composition: [{ arm: "lancers", men: 200, guns: 0 }],
      totalMen: 200, guns: 0, placeId: "sanchez-camp", placeName: "Sánchez's camp", positionNote: "About an hour's ride south", posture: "camped",
      fatigue: 0, ammoPct: 100, foodDays: 3, underEye: false, asOf: "1811-03-27T09:00",
    },
  ],
  beliefs: [
    { id: "b1", subject: { kind: "unit", id: "patrol" }, statement: "About 80 French dragoons have stopped 400 yards from the wood. They have seen horses, but perhaps not how many.", placeId: "wood", placeName: "The oak wood", strength: { low: 60, best: 80, high: 100 }, confidence: "certain", basis: "saw", source: "own eyes", observedAt: T0, learnedAt: T0, staleAfterHours: 1, state: "current", ageHours: 0, stale: false },
    { id: "b2", subject: { kind: "unit", id: "reynier" }, statement: "Reynier's corps is still at Sabugal, three miles north.", placeId: "sabugal", placeName: "Sabugal", strength: { low: 8000, best: 9500, high: 11000 }, confidence: "probable", basis: "told", source: "scouts on the ridge", observedAt: "1811-03-27T12:00", learnedAt: "1811-03-27T13:00", staleAfterHours: 6, state: "current", ageHours: 3, stale: false },
    { id: "b3", subject: { kind: "route", id: "r-ford" }, statement: "The upper ford is waist-deep on firm gravel. Men and horses can cross. Guns cannot.", placeId: "ford", placeName: "Upper ford", confidence: "certain", basis: "told", source: "Captain Ormsby, who waded it four times", observedAt: "1811-03-27T03:00", learnedAt: "1811-03-27T06:00", staleAfterHours: 72, state: "current", ageHours: 12, stale: false },
    { id: "b4", subject: { kind: "matter" }, statement: "Wellington will have his whole army up on the 28th and means to attack if Reynier stays.", confidence: "certain", basis: "told", source: "Lord Wellington, in person", observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 48, state: "current", ageHours: 19, stale: false },
    { id: "b5", subject: { kind: "unit", id: "junot" }, statement: "Junot's corps came out of the hills east of the wood and has not moved since.", placeId: "east-road", placeName: "The east road", strength: { low: 6000, best: 8000, high: 10000 }, confidence: "guess", basis: "told", source: "a scout who watched their fires", observedAt: "1811-03-26T21:00", learnedAt: "1811-03-27T01:00", staleAfterHours: 12, state: "current", ageHours: 18, stale: true },
    { id: "b6", subject: { kind: "matter" }, statement: "The couriers got through, yet neither Junot nor Ney has moved. He does not know why.", confidence: "probable", basis: "inferred", source: "Sánchez's riders", observedAt: "1811-03-27T09:00", learnedAt: "1811-03-27T09:00", staleAfterHours: 12, state: "current", ageHours: 6, stale: false },
    { id: "b7", subject: { kind: "unit", id: "ney" }, statement: "He has lost track of Ney's corps. It was last heard of near Alfaiates.", placeId: "alfaiates", placeName: "Alfaiates", confidence: "rumour", basis: "told", source: "a muleteer", observedAt: "1811-03-25T12:00", learnedAt: "1811-03-25T18:00", staleAfterHours: 12, state: "lost", ageHours: 51, stale: true },
  ],
  people: [
    { id: "taylor", name: "Colonel Taylor", role: "Commands the brigade under Charles", side: "allied", where: "The oak wood", status: "well", note: "Steady. Says what he thinks." },
    { id: "ormsby", name: "Captain Ormsby", role: "Rifles; found the upper ford", side: "allied", where: "Upper ford", status: "well", note: "Invented for the campaign." },
    { id: "sanchez", name: "Don Julián Sánchez", role: "Leader of the Spanish lancers", side: "allied", where: "About an hour south", status: "well" },
    { id: "wellington", name: "Lord Wellington", role: "Commander of the army", side: "allied", where: "A barn west of the river", status: "well" },
    { id: "reynier", name: "General Reynier", role: "Commands the French corps at Sabugal", side: "french", where: "Sabugal, as far as Charles knows", status: "well" },
  ],
  letters: [
    { id: "l1", from: "Captain Ormsby", to: "Charles", writtenAt: "1811-03-27T04:00", dueAt: "1811-03-27T06:00", arrivedAt: "1811-03-27T06:00", status: "arrived", summary: "The upper ford will take infantry and horses, not guns.", body: "Sir, I have been over four times with the shepherd. Waist-deep, firm gravel, thirty yards across. The far bank is steep for ten feet and soft above. Men and horses will do it. I would not try a gun. The French pickets downstream heard nothing. I remain at the ford with a dozen men. Ormsby." },
    { id: "l2", from: "Don Julián Sánchez", to: "Charles", writtenAt: "1811-03-27T08:00", dueAt: "1811-03-27T09:00", arrivedAt: "1811-03-27T09:00", status: "arrived", summary: "Couriers were let through, as ordered. Nothing has stirred.", body: "We let two riders pass in the night, as you asked. They went towards the east road. Since then nothing moves there. My men are an hour from you. Send, and we come." },
  ],
  map: {
    title: "The Côa above Sabugal",
    caveat: "Sketch, not to scale",
    rivers: [{ id: "coa", name: "River Côa", points: RIVER }],
    labels: [{ text: "To Guarda", x: 14, y: 8 }],
    terrain: [
      { id: "t-valley", kind: "valley", name: "Côa valley", points: [[59, 96], [55, 84], [51, 73], [53, 61], [48, 49], [50, 37], [45, 25], [41, 10]], relief: 1, note: "Water meadows a few hundred yards wide. Anything on them is seen from both sides", invented: false },
      { id: "t-oak", kind: "wood", name: "Oak wood", points: [[56, 49], [61, 46.5], [67, 48.5], [69.5, 54], [67, 60], [61, 62], [56.5, 59], [55, 54]], relief: 1, note: "Dense oak, hides a brigade", invented: true },
      { id: "t-scrub", kind: "wood", name: "Bank scrub", points: [[55.5, 63], [58, 65], [57.5, 71], [55.5, 77], [53.8, 73], [54.3, 67]], relief: 1, note: "Alder and scrub along the east bank. Cover for men on foot, not for horses", invented: true },
      { id: "t-ridge", kind: "ridge", name: "East ridge", points: [[73, 27], [75.5, 39], [74.5, 51], [77, 63], [75.5, 75]], relief: 2, note: "Long view over the valley. The scouts watch Sabugal from here", invented: true },
      { id: "t-se", kind: "high_ground", name: "Hills towards Spain", points: [[80, 76], [90, 72.5], [99, 78], [100, 92], [91, 99], [81, 96], [77, 87]], relief: 3, note: "Steep, no guns", invented: false },
      { id: "t-nw", kind: "high_ground", name: "Guarda heights", points: [[3, 5], [17, 1.5], [31, 6], [34, 16], [27, 26], [12, 28.5], [2, 20]], relief: 2, note: "High, bare ground. The road climbs it slowly", invented: false },
      { id: "t-west", kind: "hills", name: "Low hills", points: [[13, 40], [26, 36.5], [37, 42], [39, 55], [31, 64], [17, 62.5], [10, 52]], relief: 1, note: "Rolling ground. It hides an army from the east bank", invented: false },
      { id: "t-marsh", kind: "marsh", name: "Marshy flat", points: [[44.5, 68], [48.6, 66.6], [49.4, 72.5], [48, 78], [43.5, 77.5], [42.5, 72]], relief: 1, note: "Soft ground on the west side of the ford. Slow for horses, no guns", invented: true },
      { id: "t-brook", kind: "stream", name: "Wood brook", points: BROOKS.wood!, relief: 1, note: "Ankle-deep. Its gully runs down to the river out of sight", invented: true },
      { id: "t-brook-marsh", kind: "stream", name: "Marsh brook", points: BROOKS.marsh!, relief: 1, note: "Loses itself in the soft ground by the ford", invented: true },
      { id: "t-brook-fields", kind: "stream", points: BROOKS.fields!, relief: 1, note: "A ditch a horse can jump", invented: true },
      { id: "t-brook-mill", kind: "stream", name: "Mill brook", points: BROOKS.mill!, relief: 1, note: "Steep banks near the river", invented: true },
      { id: "t-brook-south", kind: "stream", points: BROOKS.south!, relief: 1, note: "Runs down from the hills. Dry by summer", invented: true },
      { id: "t-fields", kind: "plain", name: "Open fields", points: [[58, 15], [70, 15], [70, 27], [58, 27]], relief: 1, note: "Ploughland. No cover at all", invented: false },
    ],
    elevation: sampleElevation(),
  },
  places: [
    { id: "sabugal", name: "Sabugal", x: 52, y: 35, kind: "town", bank: "east", invented: false, knownToPlayer: true },
    { id: "wood", name: "The oak wood", x: 61, y: 54, kind: "wood", bank: "east", invented: true, knownToPlayer: true },
    { id: "ford", name: "Upper ford", x: 51.5, y: 71, kind: "ford", bank: "none", invented: true, knownToPlayer: true },
    { id: "barn", name: "Wellington's barn", x: 29, y: 50, kind: "hq", bank: "west", invented: true, knownToPlayer: true },
    { id: "alfaiates", name: "Alfaiates", x: 86, y: 32, kind: "village", bank: "east", invented: false, knownToPlayer: true },
    { id: "east-road", name: "The east road", x: 86, y: 66, kind: "area", bank: "east", invented: true, knownToPlayer: true },
    { id: "sanchez-camp", name: "Sánchez's camp", x: 72, y: 86, kind: "camp", bank: "east", invented: true, knownToPlayer: true },
    { id: "guarda-road", name: "Guarda road", x: 20, y: 16, kind: "area", bank: "west", invented: false, knownToPlayer: true },
  ],
  routes: [
    { id: "r-bridge", path: [[33, 48.5], [37, 45], [40.5, 43.5], [44, 40], [47.5, 37.8], [49.6, 36.6]], from: "barn", to: "sabugal", miles: 5, kind: "road", crossing: { foot: true, horse: true, guns: true, note: "The bridge at Sabugal. The French hold it." }, knownToPlayer: true },
    { id: "r-alf", path: [[56, 33.5], [60, 34.8], [64.5, 32.5], [69, 33.5], [73.5, 31], [78, 32.8], [82, 31]], from: "sabugal", to: "alfaiates", miles: 8, kind: "road", knownToPlayer: true },
    { id: "r-wood", path: [[53.5, 38.5], [55.8, 42], [56.2, 45.5], [58.5, 48.5], [59.5, 51.5]], from: "sabugal", to: "wood", miles: 3, kind: "track", knownToPlayer: true },
    { id: "r-wf", path: [[59.5, 57.5], [57.8, 61], [56.5, 64.5], [54.8, 67.5], [53.2, 69.2]], from: "wood", to: "ford", miles: 2, kind: "track", knownToPlayer: true },
    { id: "r-ford", path: [[49, 71.5], [46, 69], [42.5, 66], [39.5, 61.5], [36, 58], [33, 53.5]], from: "ford", to: "barn", miles: 4, kind: "track", crossing: { foot: true, horse: true, guns: false, note: "Waist-deep on firm gravel." }, knownToPlayer: true },
    { id: "r-east", path: [[65, 55.5], [69, 57.8], [73, 57], [76.5, 59.5], [80, 62.5], [83.5, 63.5]], from: "wood", to: "east-road", miles: 4, kind: "track", knownToPlayer: true },
    { id: "r-ae", path: [[87.5, 37], [86, 42], [88, 47], [87, 52.5], [88.5, 58], [87, 62.5]], from: "alfaiates", to: "east-road", miles: 6, kind: "road", knownToPlayer: true },
    { id: "r-south", path: [[63, 59], [65.5, 64], [66, 69.5], [68.5, 74.5], [69.5, 80]], from: "wood", to: "sanchez-camp", miles: 6, kind: "cross_country", knownToPlayer: true },
    { id: "r-guarda", path: [[21.5, 21], [24.5, 25.5], [24, 31], [26.5, 36], [26, 41.5], [28, 46]], from: "guarda-road", to: "barn", miles: 9, kind: "road", knownToPlayer: true },
  ],
  markers: [
    { id: "m-brigade", echelon: "brigade", branch: "mixed", driftArea: [], label: "Taylor's brigade", side: "allied", kind: "own", placeId: "wood", x: 61, y: 54, strengthText: "430 rifles, 640 horse, 4 guns", ageHours: 0, source: "own eyes", confidence: "certain", tier: "clear", driftRadius: 0 },
    { id: "m-ormsby", echelon: "detachment", branch: "infantry", driftArea: [], label: "Ormsby", side: "allied", kind: "own_detached", placeId: "ford", x: 51.5, y: 71, strengthText: "12 riflemen", ageHours: 2, source: "a runner from the ford", confidence: "certain", tier: "clear", driftRadius: 0 },
    { id: "m-sanchez", echelon: "irregulars", branch: "cavalry", driftArea: [], label: "Sánchez", side: "allied", kind: "own_detached", placeId: "sanchez-camp", x: 72, y: 86, strengthText: "about 200 lancers", ageHours: 6, source: "his own letter", confidence: "probable", tier: "likely", driftRadius: 0 },
    { id: "m-wellington", echelon: "army", branch: "infantry", driftArea: [], label: "Wellington", side: "allied", kind: "reported", placeId: "barn", x: 29, y: 50, strengthText: "the leading divisions; the rest come up tomorrow", ageHours: 19, source: "Lord Wellington, in person", confidence: "probable", tier: "likely", driftRadius: 0 },
    { id: "m-patrol", echelon: "detachment", branch: "cavalry", driftArea: [], label: "Dragoon patrol", side: "french", kind: "seen", placeId: "wood", x: 61, y: 54, strengthText: "about 80 dragoons", ageHours: 0, source: "own eyes", confidence: "certain", tier: "clear", driftRadius: 0 },
    { id: "m-reynier", echelon: "corps", branch: "infantry", driftArea: [alongRoad([[45, 28], [49, 32], [52, 35], [57, 34.5], [63, 33], [70, 32.5]], 2.2, 3.4)], label: "Reynier", side: "french", kind: "reported", placeId: "sabugal", x: 52, y: 35, strengthText: "about 9,500", ageHours: 3, source: "scouts on the ridge", confidence: "probable", tier: "likely", driftRadius: 0 },
    { id: "m-junot", echelon: "corps", branch: "infantry", driftArea: [alongRoad([[69, 57.8], [76.5, 59.5], [83.5, 63.5], [86, 66], [87, 62.5], [88.5, 58], [87, 52.5], [88, 47], [86, 42], [87.5, 37]], 1.8, 4.2)], label: "Junot", side: "french", kind: "stale", placeId: "east-road", x: 86, y: 66, strengthText: "perhaps 8,000", ageHours: 18, source: "a scout who watched their fires", confidence: "guess", tier: "unknown", driftRadius: 11 },
    { id: "m-ney", echelon: "corps", branch: "infantry", driftArea: [], label: "Ney", side: "french", kind: "lost", placeId: "alfaiates", x: 86, y: 32, ageHours: 51, source: "a muleteer", confidence: "rumour", tier: "unknown", driftRadius: 0 },
  ],
  sight: mockSight,
  theatre: mockTheatre,
  strategic: mockStrategic,
  background: "Charles is a British cavalry and intelligence officer. He held Masséna at the Mondego, shut the road at Alfaiates with Sánchez, and now has a brigade hidden on the enemy's side of the Côa.",
};

const situation0: Situation = {
  headline: "A French patrol has found the wood.",
  recap: "The brigade has been hidden on the east bank of the Côa since the 22nd, between Reynier at Sabugal and Junot on the east road. Wellington wants a ford and a brigade that has not been found. Last night Ormsby found a ford for men and horses, but not for guns. This afternoon about 80 dragoons followed hoofprints into the trees.",
  scene: "The dragoons have stopped four hundred yards off, where the track enters the oaks. Their officer stands in his stirrups. He is looking at the ground, not at the trees.\n\n> **Taylor:** \"They've seen horses. I don't think they've seen how many.\"\n\nThe brigade is in the saddle and silent. *Nobody has fired.* If the patrol rides back to Sabugal, Charles thinks Reynier could have infantry here in under two hours.",
  knows: [
    "The patrol is about 80 dragoons, stopped and unsure.",
    "Reynier was still at Sabugal at noon, three miles north.",
    "The upper ford, two miles south, takes men and horses but not guns.",
    "Darkness is about three and a half hours away.",
    "He has 430 riflemen, 640 horsemen and four guns.",
  ],
  suspects: [
    "Somebody saw his party cross the river yesterday evening.",
    "The patrol has not yet sent a rider back.",
    "Junot is still on the east road, though the report is 18 hours old.",
  ],
  unknown: [
    "Whether more French are behind the patrol.",
    "Why neither Junot nor Ney has moved, though the couriers got through.",
    "Where Ney is.",
  ],
  options: [
    { key: "A", title: "Everyone crosses now", plan: "The whole brigade goes to the upper ford at once and crosses to the west bank.", gain: "The brigade is safe by five.", risk: "The guns are lost, nobody is left watching, and the French may find the ford." },
    { key: "B", title: "Surround the patrol", plan: "Horsemen close round the patrol from both flanks and take it whole, without firing.", gain: "It could buy the whole night.", risk: "One shot or one escaped rider brings Reynier." },
    { key: "C", title: "Have Sánchez show himself", plan: "Send for Sánchez to appear with his lancers and ride off south.", gain: "They may think they have only found guerrillas.", risk: "He needs an hour to get here." },
    { key: "D", title: "Break out south", plan: "The brigade leaves by the south, into the hills, with the guns.", gain: "He keeps everything together.", risk: "He is out of reach when Wellington attacks." },
    { key: "E", title: "Riflemen cross and hold the ford", plan: "The riflemen cross now and hold the far bank. The horsemen cover them, ready to follow.", gain: "The slowest men get out first, and Wellington keeps his ford.", risk: "The guns must be hidden, and the brigade is split for an hour." },
  ],
  recommendation: { key: "E", speaker: "Colonel Taylor", why: "It gets the men who cannot outrun cavalry across first, and it saves the ford for tomorrow." },
};

const rolls1: PublicRolls = {
  open: [
    { checkId: "c1", name: "The riflemen reach the ford unseen", odds: 70, factors: [{ label: "Good cover along the bank", mod: 10 }, { label: "Daylight", mod: -10 }], roll: 41, pass: true, line: "The riflemen file down the gully and are not seen." },
    { checkId: "c2", name: "The guns are hidden well", odds: 55, factors: [{ label: "Little time", mod: -10 }, { label: "Thick undergrowth", mod: 10 }], roll: 73, pass: false, line: "Two guns are under brushwood. Two still stand by the track." },
    { checkId: "c3", name: "The horsemen keep the patrol at a distance", odds: 75, factors: [{ label: "Eight to one", mod: 5 }], roll: 22, pass: true, line: "A troop shows itself at the wood's edge. The dragoons fall back a little and stop again." },
  ],
  sealedCount: 2,
};

const digest1: PlayerDigest = {
  from: T0, to: T1, elapsedText: "Two hours",
  rolls: rolls1,
  lines: [
    "The riflemen are across and hold the west bank at the upper ford.",
    "Two guns are hidden. Two are not.",
    "The patrol drew off north at about half past four. Charles could not see how far.",
    "A runner from Ormsby: the ford is quiet.",
  ],
  stopsBecause: "The patrol has gone and the light is going. He must decide about the guns and the horsemen.",
};

const scene1 =
  "By five the last of the riflemen are dripping on the west bank, and Ormsby has them lining the gravel.\n\nThe dragoons stood for an hour. Then their officer turned them and they went back up the track at a walk, **towards Sabugal.**\n\n> **Taylor:** \"He'll make his report within the hour. Two of the guns are still in the open, and I can't get them over that ford.\"\n\nThe sun is low over the far bank. *Nothing has come down the track yet.*";

const situation1: Situation = {
  headline: "The riflemen are across. The patrol has gone north.",
  recap: "A French patrol found the wood at three. Charles sent the riflemen over the upper ford and held the horsemen back to cover them. The patrol watched for an hour and then rode off towards Sabugal. Two of the four guns are still not hidden.",
  scene: scene1,
  knows: [
    "430 riflemen hold the west bank at the upper ford.",
    "640 horsemen and the guns are still in the wood.",
    "The patrol left at half past four, going north.",
    "About an hour and a half of daylight is left.",
  ],
  suspects: ["The patrol will report horses in the wood, and perhaps a troop of cavalry.", "Reynier could have infantry here soon after dark."],
  unknown: ["What the patrol saw.", "Whether Reynier will come tonight, or wait for morning.", "Where Junot and Ney are now."],
  options: [
    { key: "A", title: "Horsemen cross at dusk; spike the guns", plan: "Spike and bury the guns, then take the horsemen over the ford as the light goes.", gain: "The whole brigade is on Wellington's side by dark.", risk: "The guns are gone for good, and nobody watches the east bank." },
    { key: "B", title: "Hide the guns properly and stay", plan: "Use the last light to hide all four guns. The horsemen stay in the wood tonight.", gain: "He keeps the guns and his eyes on Reynier.", risk: "If infantry come in the night, the horsemen must run for the ford in the dark." },
    { key: "C", title: "Send the guns south with Sánchez", plan: "Sánchez escorts the guns into the hills. The horsemen cover them, then cross.", gain: "The guns are saved without the ford.", risk: "It takes Sánchez an hour to arrive, and the guns are slow." },
    { key: "D", title: "Leave a watch, cross the rest", plan: "Fifty picked horsemen stay to watch the track. The rest cross at dusk.", gain: "Wellington still has warning of any move.", risk: "Fifty men alone on the wrong bank." },
  ],
  recommendation: { key: "D", speaker: "Colonel Taylor", why: "Lord Wellington asked for warning above all, and fifty men can hide where six hundred cannot." },
};

function view1(): PlayerView {
  const v: PlayerView = structuredClone(view0);
  v.now = T1;
  v.nowText = "Wednesday 27 March 1811, 5 pm";
  v.hoursOfDaylightLeft = 1.5;
  const brigade = v.ownForce[0]!;
  brigade.name = "Taylor's horsemen and guns";
  brigade.composition = [{ arm: "horse", men: 640, guns: 0 }, { arm: "gunners", men: 48, guns: 4 }];
  brigade.totalMen = 688;
  brigade.positionNote = "Two guns hidden, two in the open";
  brigade.asOf = T1;
  v.ownForce.splice(1, 1, {
    id: "rifles", name: "The riflemen", commander: "Captain Ormsby", composition: [{ arm: "rifles", men: 442, guns: 0 }], totalMen: 442, guns: 0,
    placeId: "ford", placeName: "Upper ford", positionNote: "West bank", posture: "deployed", fatigue: 2, ammoPct: 100, foodDays: 1.5, underEye: false, asOf: "1811-03-27T16:30",
  });
  v.markers = v.markers.map((m) => {
    if (m.id === "m-brigade") return { ...m, label: "Taylor's horse and guns", strengthText: "640 horse, 4 guns" };
    if (m.id === "m-ormsby") return { ...m, label: "Riflemen", strengthText: "442 riflemen", ageHours: 0.5 };
    if (m.id === "m-patrol") return { ...m, kind: "reported" as const, placeId: "sabugal", x: 57, y: 43, ageHours: 0.5, source: "the picket on the track", confidence: "probable" as const, tier: "likely" as const };
    return { ...m, ageHours: m.ageHours + 2, driftRadius: m.kind === "stale" ? m.driftRadius + 2 : m.driftRadius };
  });
  v.sight = v.sight.map((p) => (p.kind === "eyes" ? p : { ...p, ageHours: p.ageHours + 2 }));
  v.sight.push({ x: 57, y: 43, radius: 4.5, kind: "report", ageHours: 0.5, source: "the picket on the track" });
  if (v.theatre) v.theatre = { ...v.theatre, asOf: T1, forces: v.theatre.forces.map((f) => (f.id === "f-reynier" ? { ...f, asOfText: "Reported 5 hours ago by scouts on the ridge" } : f)) };
  v.beliefs = v.beliefs.map((b) => ({ ...b, ageHours: b.ageHours + 2, stale: b.stale || b.ageHours + 2 > b.staleAfterHours }));
  v.beliefs.unshift({
    id: "b8", subject: { kind: "unit", id: "patrol" }, statement: "The patrol left the wood at half past four and rode north, towards Sabugal.", placeId: "sabugal", placeName: "Sabugal",
    strength: { low: 60, best: 80, high: 100 }, confidence: "probable", basis: "told", source: "the picket on the track", observedAt: "1811-03-27T16:30", learnedAt: "1811-03-27T16:40", staleAfterHours: 2, state: "current", ageHours: 0.5, stale: false,
  });
  return v;
}

const settings0: SettingsPublic = {
  roles: {
    interpreter: { provider: "fake", model: "fake" },
    referee: { provider: "fake", model: "fake" },
    narrator: { provider: "fake", model: "fake" },
    ask: { provider: "fake", model: "fake" },
    reveal: { provider: "fake", model: "fake" },
  },
  customBaseUrl: "",
  budget: { perTurnUsd: 0.5, perMonthUsd: 20 },
  hasKey: { anthropic: false, openrouter: false, custom: false, fake: true },
  spentThisMonthUsd: 3.42,
};

const notes0: MemoryEntry[] = [
  {
    id: "note-1", kind: "research", audience: "outside", title: "Fords of the upper Côa in spring",
    text: "The Côa above Sabugal runs in a narrow valley and is usually fordable in several places by late March, unless there has been heavy rain. Period accounts speak of fords that took infantry to the waist.\n\nNothing found says which fords would take guns. That stays a matter for the game.",
    tags: ["côa", "ford", "sabugal"],
    sources: [
      { title: "Oman, A History of the Peninsular War, vol. IV", url: "https://archive.org/details/historyofpeninsu04oman", quote: "the river was fordable at many points" },
      { title: "Sabugal, in the Portuguese survey gazetteer", url: "https://example.org/gazetteer/sabugal" },
    ],
    spoiler: false, createdAt: "2026-12-20T18:12:00.000Z",
  },
  {
    id: "note-2", kind: "research", audience: "outside", gameDate: "1811-04-03T00:00", title: "What really happened at Sabugal",
    text: "", tags: ["sabugal", "reynier"], sources: [], spoiler: true, createdAt: "2026-12-22T09:40:00.000Z",
  },
];
const notesFull: Record<string, MemoryEntry> = {
  "note-2": {
    ...notes0[1]!,
    text: "Sample only. In the real war the two armies met at Sabugal on 3 April 1811, in fog. The Light Division crossed at the wrong place and fought much of Reynier's corps alone before the rest of the army came up. Reynier drew off; the French left Portugal within days.",
    sources: [{ title: "Oman, A History of the Peninsular War, vol. IV", url: "https://archive.org/details/historyofpeninsu04oman" }, { title: "A source with a bad address", url: "javascript:alert(1)" }],
  },
};
const chronicle0: MemoryEntry[] = [
  { id: "ch-1", kind: "chapter", audience: "player", gameDate: "1811-03-05T08:00", title: "The pursuit from the Mondego", text: "Charles held the fords of the Mondego for three days with two squadrons, and Masséna turned north. Wellington gave him Taylor's brigade and told him to stay on the French flank.", tags: ["mondego", "masséna", "taylor"], sources: [], spoiler: false, createdAt: "2026-12-10T10:00:00.000Z" },
  { id: "ch-2", kind: "chapter", audience: "player", gameDate: "1811-03-18T06:00", title: "The road shut at Alfaiates", text: "With Sánchez's lancers he closed the Alfaiates road to French couriers for four days. Two bags of letters were taken. He crossed the Côa on the 22nd and hid the brigade in the oak wood.", tags: ["alfaiates", "sánchez", "côa"], sources: [], spoiler: false, createdAt: "2026-12-14T10:00:00.000Z" },
  { id: "tn-10", kind: "turn", audience: "player", gameDate: "1811-03-26T14:00", turnSeq: 10, title: "He rides to Wellington", text: "**Order:** Charles rides to the barn west of the river to report in person.\n\nHe reached Lord Wellington at dusk. Wellington wants a ford and a brigade that has not been found.", tags: ["wellington", "barn"], sources: [], spoiler: false, createdAt: "2026-12-18T10:00:00.000Z" },
  { id: "tn-11", kind: "turn", audience: "player", gameDate: "1811-03-26T20:30", turnSeq: 11, title: "Ormsby finds the upper ford", text: "**Order:** Charles rejoins the brigade. Captain Ormsby looks for a ford with the shepherd. Sánchez lets couriers pass.\n\nThe ford takes men and horses, not guns. On the afternoon of the 27th a French patrol followed hoofprints into the wood.", tags: ["ormsby", "ford", "patrol"], sources: [], spoiler: false, createdAt: "2026-12-19T10:00:00.000Z" },
  { id: "st-1", kind: "story", audience: "player", gameDate: "1810-09-27T06:00", title: "Bussaco, and how he came to the staff", text: "From the story as first told: Charles carried Craufurd's message along the ridge at Bussaco and was taken on to the staff that winter, behind the Lines.", tags: ["bussaco", "craufurd"], sources: [], spoiler: false, createdAt: "2026-12-01T10:00:00.000Z" },
  { id: "st-2", kind: "story", audience: "player", gameDate: "1811-02-10T09:00", title: "The household in Lisbon", text: "From the story as first told: his wife took the house on the Rua do Alecrim and wrote weekly. Her letters reach him about ten days late.", tags: ["lisbon", "household"], sources: [], spoiler: false, createdAt: "2026-12-01T10:05:00.000Z" },
];

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createMockApi(opts: { speed?: number } = {}): Api {
  const speed = opts.speed ?? 1;
  let view = structuredClone(view0);
  let turn: TurnPublic = { id: "turn-12", seq: 12, state: "situation", startedAt: T0, situation: situation0, qa: [] };
  let settings = structuredClone(settings0);
  let publicRolls: PublicRolls | undefined;
  let busy = false;
  let failedOnce = false;
  let qaCount = 0;
  let notes = structuredClone(notes0);
  const full = structuredClone(notesFull);
  const finished: TurnPublic[] = [
    {
      id: "turn-11", seq: 11, state: "narrated", startedAt: "1811-03-26T20:00",
      situation: { ...situation0, headline: "Evening of the 26th, with Wellington in the barn.", options: situation0.options.slice(0, 3) },
      order: {
        revision: 2, rawText: "Charles stays with the brigade, ready to break out. A captain takes the ford.", confirmedAt: "1811-03-26T20:30",
        readBack: { restated: "Charles rejoins the brigade and keeps it hidden and ready to break out. Captain Ormsby finds a ford with the shepherd. Sánchez lets couriers pass.", tasks: [], characterLocation: "With the brigade in the oak wood", assumptions: [] },
      },
      digest: {
        from: "1811-03-26T20:30", to: T0, elapsedText: "A night and most of a day",
        rolls: {
          open: [
            { checkId: "p1", name: "Ormsby finds a ford for infantry", odds: 70, factors: [], roll: 47, pass: true, line: "Waist-deep on firm gravel, two miles south." },
            { checkId: "p2", name: "The ford will take guns", odds: 40, factors: [{ label: "Steep, soft far bank", mod: -15 }], roll: 61, pass: false, line: "Not guns." },
            { checkId: "p3", name: "The brigade stays hidden", odds: 75, factors: [], roll: 86, pass: false, line: "Dragoons follow hoofprints into the trees." },
          ],
          sealedCount: 3,
        },
        lines: ["Ormsby found the upper ford.", "Couriers were let through.", "A French patrol found the wood at about three."],
        stopsBecause: "A patrol has found the wood.",
      },
      qa: [],
    },
  ];
  const listeners = new Set<(e: ServerEvent) => void>();
  const emit = (e: ServerEvent) => listeners.forEach((l) => l(structuredClone(e)));
  const state = (): StateResponse => structuredClone({ view, turn, publicRolls, settings, busy });

  async function resolve(fromStage: "start" | "narrate") {
    busy = true;
    try {
      if (fromStage === "start") {
        emit({ type: "stage", label: "Working out what could happen" });
        await wait(900 * speed);
        turn = { ...turn, state: "planned" };
        emit({ type: "stage", label: "Fixing the odds" });
        await wait(700 * speed);
        emit({ type: "stage", label: "Throwing the dice" });
        await wait(600 * speed);
        publicRolls = rolls1;
        turn = { ...turn, state: "rolled", digest: digest1 };
        emit({ type: "rolls", rolls: rolls1, digest: digest1 });
        await wait(1200 * speed);
        if (/\bfail\b/i.test(turn.order?.rawText ?? "") && !failedOnce) {
          failedOnce = true;
          busy = false;
          turn = { ...turn, error: { stage: "narrate", message: "The writer did not answer in time. The dice are safe and will not be thrown again.", retryable: true } };
          emit({ type: "error", stage: "narrate", message: turn.error!.message, retryable: true });
          return;
        }
      }
      emit({ type: "stage", label: "Writing what Charles sees" });
      await wait(500 * speed);
      for (const piece of scene1.match(/\S+\s*/g) ?? []) {
        emit({ type: "scene_delta", text: piece });
        await wait(35 * speed);
      }
      await wait(500 * speed);
      finished.push({ ...turn, state: "narrated", error: undefined });
      view = view1();
      turn = { id: "turn-13", seq: 13, state: "situation", startedAt: T1, situation: situation1, qa: [] };
      publicRolls = undefined;
      busy = false;
      emit({ type: "state", state: state() });
      // What the referee asked to have looked up arrives later, in the background.
      void wait(1500 * speed).then(() => {
        if (notes.some((n) => n.id === "note-bg")) return;
        notes = [...notes, {
          id: "note-bg", kind: "research", audience: "outside", title: "How fast French infantry marched by night",
          text: "Period practice put a night march on a poor road at about two miles an hour, with halts. Sample only.",
          tags: ["march"], sources: [{ title: "Nafziger, Imperial Bayonets", url: "https://example.org/imperial-bayonets" }], spoiler: false, createdAt: new Date().toISOString(),
        }];
        emit({ type: "note", id: "note-bg", title: "How fast French infantry marched by night", spoiler: false });
      });
    } finally {
      busy = false;
    }
  }

  return {
    state: async () => state(),
    async ask(question, mode) {
      await wait((mode === "research" ? 2600 : 500) * speed);
      qaCount += 1;
      const base = { id: `qa-${qaCount}`, at: new Date().toISOString(), question, sources: [], spoiler: false };
      let entry: QAEntry;
      if (mode === "research") {
        const spoiler = /\b(happen|happened|battle|outcome|won|win)\b/i.test(question);
        const id = `note-q${qaCount}`;
        const sources = [
          { title: "Oman, A History of the Peninsular War, vol. IV", url: "https://archive.org/details/historyofpeninsu04oman" },
          { title: "Napier, History of the War in the Peninsula, book XII", url: "https://example.org/napier/book-12" },
        ];
        const fullText = spoiler
          ? "Sample only. In the real war Wellington attacked Reynier at Sabugal on 3 April 1811, in fog. The French were driven off and left Portugal within the week."
          : "Sample only. A French dragoon regiment of 1811 took the field with three or four squadrons, seldom more than 500 sabres after a winter in Portugal. A patrol of 80 would be most of one squadron.";
        const safe = "The ground and the armies are as the game shows them: Reynier's corps lay about Sabugal at the end of March 1811, behind the Côa. What came of it afterwards is in the full note.";
        const note: MemoryEntry = { id, kind: "research", audience: "outside", title: spoiler ? "Sabugal, spring 1811: what followed" : "French dragoon regiments in 1811", text: fullText, tags: [], sources, spoiler, createdAt: base.at };
        full[id] = note;
        notes = [...notes, spoiler ? { ...note, text: "", sources: [] } : note];
        entry = { ...base, id, mode: "research", answer: spoiler ? safe : fullText, suggestOutside: false, sources: spoiler ? [] : sources, spoiler };
      } else if (mode === "reveal") {
        entry = { ...base, mode: "reveal", answer: "Sample hidden truth (mock only): the patrol's officer has counted about forty horses and takes them for guerrillas. He has not yet sent a rider back.", suggestOutside: false };
      } else if (/\b(really|truth|actually)\b/i.test(question)) {
        entry = { ...base, mode: "charles", answer: "Charles cannot know that from where he stands. He can see the patrol and nothing behind it.", suggestOutside: true };
      } else if (/\b(rule|dice|odds|how does|game)\b/i.test(question)) {
        entry = { ...base, mode: "outside", answer: "Nothing is rolled until you commit an order. The odds are fixed first, with their reasons, and then the dice are thrown once. Rolls that Charles could not observe stay sealed.", suggestOutside: false };
      } else {
        entry = { ...base, mode: "charles", answer: "Taylor reckons the ford is forty minutes away for men on foot, by the gully along the bank, and that the riflemen could be over within the hour. The guns cannot follow them.", suggestOutside: false };
      }
      turn = { ...turn, qa: [...turn.qa, entry] };
      return { entry: structuredClone(entry) };
    },
    async draft(text) {
      await wait(700 * speed);
      const revision = (turn.draft?.revision ?? 0) + 1;
      const keys = [...new Set((text.toUpperCase().match(/\b[A-F]\b/g) ?? []))];
      const chosen = turn.situation.options.filter((o) => keys.includes(o.key));
      const restated = chosen.length ? chosen.map((o) => o.plan).join(" Then: ") : text.trim();
      turn = {
        ...turn, state: "drafted",
        draft: {
          rawText: text, revision,
          readBack: {
            restated,
            tasks: [
              { who: "Captain Ormsby and the riflemen", what: "Cross at the upper ford and hold the west bank", where: "Upper ford", when: "At once" },
              { who: "Colonel Taylor and the horsemen", what: "Cover the crossing and keep the patrol at a distance without firing", where: "The oak wood", condition: "Follow across if infantry appear" },
              { who: "The gunners", what: "Hide the four guns in the undergrowth", where: "The oak wood" },
            ],
            characterLocation: "With Taylor and the horsemen at the edge of the wood",
            assumptions: ["Nobody fires unless fired upon.", "Sánchez is not sent for."],
            question: revision === 1 ? "If the patrol comes on, do the horsemen charge it or fall back to the ford?" : undefined,
            warning: { speaker: "Colonel Taylor", text: "For an hour we'll be in two halves with a river between us, sir. If Reynier's infantry come in that hour, the guns are gone." },
          },
        },
      };
      return state();
    },
    async cancel() {
      await wait(150 * speed);
      turn = { ...turn, state: "situation", draft: undefined };
      return state();
    },
    async commit(revision) {
      if (!turn.draft || turn.draft.revision !== revision) throw new Error("That read-back is out of date. Give the order again.");
      turn = { ...turn, state: "committed", order: { revision, rawText: turn.draft.rawText, readBack: turn.draft.readBack, confirmedAt: view.now } };
      busy = true;
      void resolve("start");
    },
    async retry() {
      turn = { ...turn, error: undefined };
      busy = true;
      void resolve("narrate");
    },
    journal: async () => ({ turns: structuredClone(finished) }),
    async notes() {
      await wait(150 * speed);
      return { notes: structuredClone(notes) };
    },
    async openNote(id) {
      await wait(300 * speed);
      const note = full[id];
      if (!note) throw new Error("That note could not be found.");
      notes = notes.map((n) => (n.id === id ? note : n));
      return { note: structuredClone(note) };
    },
    async chronicle(q) {
      await wait(150 * speed);
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hit = (e: MemoryEntry) => words.every((w) => `${e.title} ${e.text} ${e.tags.join(" ")}`.toLowerCase().includes(w));
      return { entries: structuredClone(chronicle0.filter(hit)) };
    },
    settings: async () => structuredClone(settings),
    async saveSettings(s: Settings) {
      await wait(200 * speed);
      settings = { ...settings, ...structuredClone(s) };
      return structuredClone(settings);
    },
    async setKey(provider: ProviderId, key: string) {
      await wait(200 * speed);
      settings = { ...settings, hasKey: { ...settings.hasKey, [provider]: key.trim().length > 0 } };
      return structuredClone(settings);
    },
    async test(ref: ModelRef) {
      await wait(600 * speed);
      if (ref.provider === "fake") return { ok: true, detail: "The built-in stand-in answered." };
      if (!settings.hasKey[ref.provider]) return { ok: false, detail: "No key is stored for this provider." };
      return { ok: true, detail: `Mock: ${ref.model || "the model"} would be asked here.` };
    },
    subscribe(onEvent) {
      listeners.add(onEvent);
      return () => void listeners.delete(onEvent);
    },
  };
}
