/**
 * The opening position: 15:00 on Wednesday 27 March 1811, in the oak wood on the east bank
 * of the Côa above Sabugal. Taken from play (the replay from 5 March 1811). Every figure that
 * play left loose is settled in ../NOTES.md, and the totals there are tested.
 *
 * This file is raw data. Nothing here is trusted until index.ts has parsed it.
 */
import type { z } from "zod";
import type { World, Situation } from "@desk/contracts";
import { buildElevation, smoothLine, windingPath, type Pt, type ReliefSetting } from "./relief";
import { rawTheatre } from "./theatre/theatre";
import { rawStrategic } from "./theatre/strategic";

type WorldInput = z.input<typeof World>;
type SituationInput = z.input<typeof Situation>;

export const NOW = "1811-03-27T15:00";

/** Enemy units Charles is said to know about at 15:00, and the one he is not. Used by the tests. */
export const ENEMY_UNITS_KNOWN_TO_CHARLES = ["french-patrol", "reynier", "junot", "ney", "drouet"] as const;
export const ENEMY_UNITS_NOT_KNOWN_TO_CHARLES = ["french-reserve"] as const;

/** Totals under the player's command. Must match NOTES.md. */
export const PLAYER_COMMAND_TOTALS = { men: 1120, guns: 4, rifles: 430, horse: 640, gunners: 50, inTheWood: 1070, onTheRidge: 50 } as const;

/* ───────────── map ───────────── */

const places: WorldInput["places"] = [
  { id: "sabugal", name: "Sabugal", x: 50, y: 40, kind: "town", bank: "east", note: "Town and bridge on the Côa." },
  { id: "oak-wood", name: "The oak wood", x: 53, y: 52, kind: "wood", bank: "east", invented: true, note: "Thick oak wood on the east bank, three miles south of Sabugal. The brigade came into it on the 22nd." },
  { id: "wood-edge", name: "North edge of the oak wood", x: 52, y: 50.5, kind: "area", bank: "east", invented: true, note: "Open ground and the first trees, about 400 yards from the brigade. The track from the horse ford comes in here." },
  { id: "horse-ford", name: "The horse ford", x: 50, y: 48, kind: "ford", bank: "none", invented: true, note: "Found by Taylor on the 24th. When Charles crossed here on the evening of the 26th, horses could cross, infantry would have been chest-deep, and guns could not." },
  { id: "upper-ford", name: "The upper ford", x: 51, y: 60, kind: "ford", bank: "none", invented: true, note: "The shepherd's ford, two miles south of the wood. Proved by Captain Ormsby in the dark of 26–27 March, when it was waist-deep on firm gravel: foot yes, horse yes, guns no." },
  { id: "barn", name: "Wellington's barn", x: 30, y: 46, kind: "hq", bank: "west", invented: true, note: "A barn on the west bank, about two hours' ride from the wood by night. Wellington had his headquarters in it on the evening of the 26th." },
  { id: "west-road", name: "Road behind Wellington", x: 8, y: 52, kind: "area", bank: "west", invented: true, note: "The road up from the west, about a day's march behind the barn." },
  { id: "ridge", name: "The ridge above Junot", x: 60, y: 53, kind: "ridge", bank: "east", invented: true, note: "Wet, bare ridge east of the wood. It looks down on the bivouac ground to the east. From its northern spur a man with a glass can see Sabugal." },
  { id: "junot-camp", name: "Junot's bivouac", x: 64, y: 54, kind: "camp", bank: "east", invented: true, note: "Five miles south-east of Sabugal, on the hill road towards Alfaiates. Charles counted camp fires here on the night of the 25th." },
  { id: "tracks", name: "The tracks towards Alfaiates", x: 75, y: 56, kind: "area", bank: "east", invented: true, note: "Hill tracks between the bivouac ground and Alfaiates. French couriers have ridden them." },
  { id: "alfaiates", name: "Alfaiates", x: 88, y: 50, kind: "village", bank: "east", note: "Where the roads to Spain meet. Charles and Sánchez shut the road here from 18 to 22 March and took about 60 wagons." },
  { id: "south-hills", name: "The hills to the south", x: 61, y: 73, kind: "area", bank: "east", invented: true, note: "Empty hill country south of the wood. The way out named in the breakout plan, and the only one guns can take." },
  { id: "rapoula", name: "The ford at Rapoula", x: 51, y: 30, kind: "ford", bank: "none", note: "Below Sabugal. The riflemen and guns held it from 18 to 22 March, before the rain. Not tried since the river rose on the 23rd." },
  { id: "guarda-road", name: "The Guarda road", x: 16, y: 13, kind: "area", bank: "west", note: "The road north-west from Sabugal towards Guarda. This point is about a day's march from Sabugal." },
  { id: "guarda", name: "Guarda", x: 5, y: 4, kind: "town", bank: "west", note: "Hill town to the north-west. The French passed through it going south and coming back." },
  { id: "almeida-way", name: "Towards Almeida", x: 56, y: 3, kind: "area", bank: "east", note: "The fortress of Almeida, well to the north, off this sketch." },
  { id: "rodrigo-way", name: "Towards Ciudad Rodrigo", x: 96, y: 14, kind: "area", bank: "east", note: "The French base in Spain, north-east of Alfaiates, off this sketch. Bread for Masséna's army has come from here." },
  { id: "coria-way", name: "The mountains towards Coria", x: 84, y: 92, kind: "area", bank: "east", note: "Nearly empty hills on the way to Coria and Plasencia. Masséna marched into them and starved." },
  { id: "massena-hq", name: "Masséna's headquarters", x: 31, y: 24, kind: "area", bank: "west", invented: true, knownToPlayer: false, note: "Not fixed by play beyond 'spread along the roads, with Masséna'. Placed between Ney and Sabugal." },
  { id: "far-away", name: "Off the map", x: 4, y: 96, kind: "area", bank: "none", note: "Lisbon, Coimbra, Trancoso, Badajoz, England. People here can only be reached by letter." },
];

const routes: WorldInput["routes"] = [
  { id: "r-sabugal-wood", from: "sabugal", to: "oak-wood", miles: 3, kind: "track" },
  { id: "r-sabugal-horseford", from: "sabugal", to: "horse-ford", miles: 2, kind: "track" },
  { id: "r-horseford-edge", from: "horse-ford", to: "wood-edge", miles: 0.75, kind: "track" },
  { id: "r-edge-wood", from: "wood-edge", to: "oak-wood", miles: 0.25, kind: "track" },
  { id: "r-wood-upperford", from: "oak-wood", to: "upper-ford", miles: 2, kind: "track" },
  { id: "r-upperford-barn", from: "upper-ford", to: "barn", miles: 6, kind: "cross_country", crossing: { foot: true, horse: true, guns: false, note: "Waist-deep on firm gravel. Proved for foot and horse. The bed will not take guns." } },
  { id: "r-horseford-barn", from: "horse-ford", to: "barn", miles: 5, kind: "cross_country", crossing: { foot: false, horse: true, guns: false, note: "Horses can cross. Infantry would be chest-deep in a strong stream. No guns." } },
  { id: "r-sabugal-barn", from: "sabugal", to: "barn", miles: 5.5, kind: "road", crossing: { foot: true, horse: true, guns: true, note: "The bridge at Sabugal." } },
  { id: "r-wood-ridge", from: "oak-wood", to: "ridge", miles: 2, kind: "cross_country" },
  { id: "r-ridge-junot", from: "ridge", to: "junot-camp", miles: 1, kind: "cross_country" },
  { id: "r-sabugal-junot", from: "sabugal", to: "junot-camp", miles: 5, kind: "road" },
  { id: "r-junot-tracks", from: "junot-camp", to: "tracks", miles: 3, kind: "track" },
  { id: "r-tracks-alfaiates", from: "tracks", to: "alfaiates", miles: 3.5, kind: "track" },
  { id: "r-sabugal-alfaiates", from: "sabugal", to: "alfaiates", miles: 10, kind: "road" },
  { id: "r-wood-tracks", from: "oak-wood", to: "tracks", miles: 5.5, kind: "cross_country" },
  { id: "r-wood-southhills", from: "oak-wood", to: "south-hills", miles: 5, kind: "track" },
  { id: "r-upperford-southhills", from: "upper-ford", to: "south-hills", miles: 3.5, kind: "track" },
  { id: "r-southhills-tracks", from: "south-hills", to: "tracks", miles: 6, kind: "cross_country" },
  { id: "r-southhills-coria", from: "south-hills", to: "coria-way", miles: 30, kind: "track" },
  { id: "r-alfaiates-coria", from: "alfaiates", to: "coria-way", miles: 35, kind: "track" },
  { id: "r-sabugal-rapoula", from: "sabugal", to: "rapoula", miles: 2.5, kind: "track" },
  { id: "r-rapoula-barn", from: "rapoula", to: "barn", miles: 7, kind: "cross_country", crossing: { foot: false, horse: true, guns: false, note: "Held from 18 to 22 March, before the rain. Not tried since the river rose." } },
  { id: "r-rapoula-almeida", from: "rapoula", to: "almeida-way", miles: 28, kind: "road" },
  { id: "r-alfaiates-rodrigo", from: "alfaiates", to: "rodrigo-way", miles: 25, kind: "road" },
  { id: "r-sabugal-guardaroad", from: "sabugal", to: "guarda-road", miles: 15, kind: "road" },
  { id: "r-guardaroad-guarda", from: "guarda-road", to: "guarda", miles: 6, kind: "road" },
  { id: "r-barn-westroad", from: "barn", to: "west-road", miles: 14, kind: "road" },
  { id: "r-guardaroad-massena", from: "guarda-road", to: "massena-hq", miles: 7, kind: "road", knownToPlayer: false },
  { id: "r-massena-sabugal", from: "massena-hq", to: "sabugal", miles: 8, kind: "road", knownToPlayer: false },
];

/**
 * How each route really runs between its two places: turning points on the grid, smoothed into a
 * winding line. Tracks keep to valley sides, cross ridges at their low points and go round woods.
 * Drawing only: `miles` is what the rules use. Routes that leave the true-to-scale middle of the
 * sheet (see NOTES.md, section 11) are drawn shorter than their miles.
 */
const turns: Record<string, Pt[]> = {
  "r-sabugal-wood": [[51.6, 40.3], [53.4, 41.4], [54.2, 43.6], [54.6, 46], [54.2, 48.4], [53.6, 50.4]],
  "r-sabugal-horseford": [[51.6, 40.3], [53.2, 41.4], [53.4, 43.2], [52.6, 45.2], [51.4, 46.6]],
  "r-horseford-edge": [[51, 48.7], [51.6, 49.6]],
  "r-wood-upperford": [[53, 54.2], [52.6, 56.2], [52.4, 58], [51.8, 59.2]],
  "r-upperford-barn": [[49.4, 59.6], [47, 58.6], [44.4, 57.6], [42, 55.4], [39.4, 52.8], [36, 50.2], [33, 47.6]],
  "r-horseford-barn": [[48.6, 47.8], [46.4, 48.4], [43.6, 47.4], [41, 46.2], [38, 46.8], [34, 46]],
  "r-sabugal-barn": [[48.4, 40.2], [46, 41.2], [43.4, 40.6], [40.6, 42.2], [37.6, 43], [34.4, 44.8], [32, 45.2]],
  "r-wood-ridge": [[54.8, 52.6], [56.6, 52], [58.4, 52.8]],
  "r-ridge-junot": [[61.2, 54], [62.6, 53.6]],
  "r-sabugal-junot": [[51.6, 40.4], [53.6, 41.6], [55.8, 42.2], [58, 43.2], [60.4, 44.4], [62.6, 46.6], [64, 49.6], [64.9, 52.2]],
  "r-junot-tracks": [[65.4, 55.6], [68, 56.6], [71.6, 56.2]],
  "r-tracks-alfaiates": [[78, 55.4], [81, 53], [84.4, 52.2], [86.6, 50.8]],
  "r-sabugal-alfaiates": [[51.8, 39.8], [54.6, 39.2], [58, 40.4], [62, 40], [66, 41.6], [70, 41.2], [74, 43], [78, 44.6], [82, 45.2], [85.4, 47.6]],
  "r-wood-tracks": [[55.4, 54.2], [58, 56.6], [61, 58.8], [64, 60.2], [67.6, 59.6], [71, 58.6], [73.4, 57.2]],
  "r-wood-southhills": [[54.6, 54], [55.8, 57], [56.4, 60.5], [57.4, 64.6], [58.8, 69]],
  "r-upperford-southhills": [[52.4, 61.4], [54.4, 63.4], [56.4, 66.6], [58.6, 70]],
  "r-southhills-tracks": [[63.6, 70.4], [66, 67], [67.4, 63.4], [70, 60.6], [72.6, 58.4]],
  "r-southhills-coria": [[62.6, 75.6], [65, 79], [68.6, 81], [71.6, 83.6], [75.4, 86.4], [79.6, 89.4]],
  "r-alfaiates-coria": [[89.6, 54], [88.4, 59], [90, 64], [90.6, 69.6], [92.4, 75], [92.8, 81], [90.6, 86.6]],
  "r-sabugal-rapoula": [[51.6, 39.9], [53.4, 38.6], [53.8, 36], [53.2, 33.4], [52.2, 31.4]],
  "r-rapoula-barn": [[49, 29.8], [46, 29.4], [43.4, 31], [41.4, 34], [39.6, 37.6], [37, 40.6], [33.6, 43.6]],
  "r-rapoula-almeida": [[52.8, 29.4], [54, 26.8], [54.4, 23], [55.4, 19.4], [55, 15], [55.6, 11], [56.6, 7]],
  "r-alfaiates-rodrigo": [[89.4, 46], [91.6, 41], [91, 35.6], [93, 30], [92.6, 24.6], [94.6, 19.4]],
  "r-guardaroad-guarda": [[13, 12.4], [13.2, 9.4], [10.2, 10.4], [9.8, 7.2], [7, 8], [7, 5]],
  "r-barn-westroad": [[27, 46.8], [24, 49], [20.6, 48.6], [17, 50.6], [13.6, 50], [10.6, 51.6]],
};

// The Guarda road is one road. A place the character does not know of lies on it, so the two hidden
// routes are cut from the same line and the known road shows nothing of where it is.
const GUARDA_ROAD_EAST: Pt[] = [[47.6, 38.6], [44.6, 37.8], [42, 35], [38.4, 34.6], [36.4, 31], [33, 29.6]];
const GUARDA_ROAD_WEST: Pt[] = [[28, 25.4], [25.6, 22.6], [25.4, 19.2], [22, 19.6], [19.4, 17.6], [19, 14.2]];

{
  const at = (id: string): Pt => {
    const p = places.find((x) => x.id === id)!;
    return [p.x, p.y];
  };
  for (const r of routes) {
    const via = turns[r.id];
    if (via) r.path = windingPath(at(r.from), via, at(r.to));
  }
  const halt = at("massena-hq");
  const whole = smoothLine([at("sabugal"), ...GUARDA_ROAD_EAST, halt, ...GUARDA_ROAD_WEST, at("guarda-road")], 3);
  const cut = whole.findIndex((p) => p[0] === halt[0] && p[1] === halt[1]);
  const set = (id: string, path: Pt[]) => {
    routes.find((r) => r.id === id)!.path = path;
  };
  set("r-sabugal-guardaroad", whole.slice(1, -1));
  set("r-massena-sabugal", whole.slice(1, cut).reverse());
  set("r-guardaroad-massena", whole.slice(cut + 1, -1).reverse());
}

/** The Côa, north (downstream) to south (upstream). Sabugal bridge, both fords and Rapoula lie on it. */
const COA: Pt[] = smoothLine(
  [
    [54, 0], [53.2, 3.5], [54.4, 6.5], [53, 9.5], [51.6, 12], [52, 15], [53.4, 17.5], [52.2, 20.5], [50.8, 23], [51.8, 26], [52.2, 28.3],
    [51, 30], // the ford at Rapoula
    [50.2, 32.2], [51.3, 34.2], [52.2, 35.8], [52.4, 37.5], [50.8, 38.2],
    [50, 40], // the bridge at Sabugal: the river loops west round the castle hill
    [50.8, 41.8], [52.2, 42.5], [51.8, 44], [50.6, 45.2], [50.7, 46.6],
    [50, 48], // the horse ford
    [50.2, 49.6], [50.8, 51.2], [50.4, 52.8], [50.5, 54], [50.2, 55.6], [50.9, 57.4], [51.3, 58.8],
    [51, 60], // the upper ford
    [51.3, 61.8], [52.6, 63.4], [52.4, 65.6], [53.2, 67.8], [54, 70], [55.8, 71.6], [56.4, 74], [58.4, 75.6], [60.2, 78], [61.4, 80.4],
    [64, 82], [66.4, 83], [68, 85.6], [70.6, 86.6], [72.4, 89], [76, 90], [78.4, 92], [81, 93.4], [83.5, 96],
  ],
  3,
);

/** A stream's line, source first, ending on the river. */
const stream = (...pts: Pt[]): Pt[] => smoothLine(pts, 3);

const ground: Omit<WorldInput["map"], "elevation"> = {
  title: "The Côa above Sabugal, 27 March 1811",
  caveat: "Sketch, not to scale",
  rivers: [{ id: "coa", name: "River Côa", points: COA }],
  labels: [
    { text: "to Guarda", x: 6, y: 9 },
    { text: "to Almeida", x: 60, y: 7 },
    { text: "to Ciudad Rodrigo", x: 88, y: 20 },
    { text: "SPAIN", x: 95, y: 60 },
    { text: "empty hills", x: 70, y: 80 },
    { text: "west bank", x: 36, y: 60 },
    { text: "east bank", x: 62, y: 44 },
  ],
  // The lie of the land as Charles knows it. Ground only: nothing here says where anyone stands.
  // Outlines are loose and meant to be smoothed. See NOTES.md, sections 10 and 11, for what is real and what is made up.
  terrain: [
    {
      id: "t-oak-wood", kind: "wood", name: "The oak wood", invented: true,
      note: "Dense oak on a gentle slope up from the river. Hides a brigade from the open ground; guns move only on the rides.",
      points: [[51.5, 50.6], [52.6, 50.2], [54, 50.4], [55.4, 51.2], [56, 52.6], [55.6, 54.4], [54.4, 55.6], [52.8, 55.8], [51.6, 55], [51.1, 53.4], [51.1, 51.8]],
    },
    {
      id: "t-wood-hollow", kind: "valley", name: "The hollow in the wood", invented: true,
      note: "A fold in the ground in the middle of the wood. Whatever stands in it cannot be seen from outside the trees.",
      points: [[54.1, 52.2], [54.3, 53.2], [54.1, 54.2]],
    },
    {
      id: "t-ford-scrub", kind: "wood", name: "Oak scrub above the upper ford", invented: true,
      note: "Thin oak and broom. Covers men on foot most of the way to the upper ford; no cover for a column of horse.",
      points: [[51.9, 57], [53.5, 56.8], [55, 58], [55.2, 60.4], [53.8, 62.4], [52.4, 62.4], [51.8, 60.6], [51.7, 58.6]],
    },
    {
      id: "t-open-ground", kind: "plain", name: "Open pasture below Sabugal", invented: true,
      note: "Bare pasture between the town and the wood. A horseman is seen a mile off; foot caught here by cavalry have no cover.",
      points: [[53, 43.4], [54.6, 42.6], [56.6, 45], [55.6, 49.4], [52.8, 49.8], [51.2, 49.4], [51.4, 47], [52.4, 45.2]],
    },
    {
      id: "t-brook", kind: "stream", name: "Brook to the horse ford", invented: true,
      note: "A shallow brook off the ridge. No obstacle, but its banks are soft and hold hoofprints.",
      points: stream([57.6, 49.2], [56.6, 48.2], [55.4, 48.2], [54.2, 47.4], [53, 47.6], [51.8, 47.2], [50.8, 47.7], [50, 48]),
    },
    {
      id: "t-water-meadows", kind: "marsh", name: "Water meadows", invented: true,
      note: "Under water whenever the river is up. Slow for foot, bad for horses, impassable to guns.",
      points: [[47, 50], [49.2, 49.6], [49.8, 52], [49.9, 55], [48.4, 57], [46.6, 55.2], [46.2, 52.2]],
    },
    {
      id: "t-ridge", kind: "ridge", name: "The ridge above Junot", relief: 2, invented: true,
      note: "Wet, bare crest. Looks east over the bivouac ground; Sabugal can be seen from its northern spur. Steep on the east face: no guns.",
      points: [[58.4, 47], [59, 49], [59.6, 51], [60, 53], [60.6, 55], [61.6, 57], [63, 58.6]],
    },
    {
      id: "t-bivouac-valley", kind: "valley", name: "The valley of the hill road", invented: true,
      note: "Sheltered hollow carrying the hill road towards Alfaiates. Good going for wagons; overlooked from the ridge.",
      points: [[61.6, 48.4], [63, 51], [64, 54], [65.6, 56.4], [68.4, 57.6], [72, 57], [75, 56]],
    },
    {
      id: "t-bivouac-stream", kind: "stream", invented: true,
      note: "The stream of the hill-road valley. It runs out round the north end of the ridge and across the pasture to the river above Sabugal. Knee-deep; wagons cross anywhere.",
      points: stream([76.5, 55.4], [74, 56.4], [71.4, 57.2], [68.6, 57.6], [66, 56.8], [64.8, 55.2], [64.4, 53], [63.2, 50.6], [62.2, 48.6], [61, 46.8], [59.4, 45.4], [57.4, 44.6], [55.4, 43.6], [53.6, 43.2], [52.2, 42.5]),
    },
    {
      id: "t-west-rise", kind: "ridge", name: "Rise on the west bank", relief: 1, invented: true,
      note: "Low rolling rise. Ground behind it cannot be seen from the east bank or from Sabugal.",
      points: [[44, 35], [43, 41], [42.6, 47], [43, 53], [44.4, 59], [47, 65]],
    },
    {
      id: "t-south-hills", kind: "hills", name: "The hills to the south", relief: 2, invented: true,
      note: "Empty hill country, tracks only. Guns can go by the track from the wood, slowly; few villages and little food.",
      points: [[56, 64], [62, 62], [69, 64], [73, 69], [74, 76], [71, 81], [66, 80.5], [62, 77], [58, 72], [55.5, 68]],
    },
    {
      id: "t-malcata", kind: "high_ground", name: "Serra da Malcata", relief: 3,
      note: "High, empty mountain on the Spanish border, running on into the Sierra de Gata. The Côa rises here. Mule tracks only; no supplies.",
      points: [[80, 70], [88, 67], [96, 69], [99, 77], [98, 88], [92, 95], [82, 96], [76, 91], [75, 83], [77, 75]],
    },
    {
      id: "t-alfaiates-upland", kind: "plain", name: "Upland towards Alfaiates", invented: true,
      note: "High rolling pasture and rye, stone walls, few trees. Fast for cavalry; dust or fires show for miles.",
      points: [[57, 34], [70, 30], [85, 33], [94, 41], [93, 50], [82, 51.5], [70, 49], [62, 44.5], [57.4, 40]],
    },
    {
      id: "t-guarda-heights", kind: "high_ground", name: "The heights of Guarda", relief: 3,
      note: "Guarda stands on high ground. The road climbs hard to it; a rearguard there sees a long way east.",
      points: [[0, 0], [10, 0], [15, 4], [15.5, 10], [12, 15.5], [5, 17], [0, 14]],
    },
    {
      id: "t-coa-lower-valley", kind: "valley", name: "The Côa below Sabugal",
      note: "The river runs north in a deepening, steep-sided valley. Crossings are few below the town.",
      points: [[51.6, 37.4], [51.4, 34], [51.2, 30], [51.6, 26], [51.8, 20.5], [52.2, 15], [52.8, 9.5], [53.6, 4], [54, 0]],
    },

    // ── the rest of the sheet: quiet ground, so that no part of it is blank ──
    {
      id: "t-castle-hill", kind: "hills", name: "The castle hill at Sabugal", relief: 3,
      note: "The town and its castle stand on a knoll in a loop of the river. It looks down on the bridge and a mile of both banks.",
      points: [[51.3, 39], [52.5, 38.9], [53, 40], [52.5, 41.1], [51.3, 41], [50.9, 40]],
    },
    {
      id: "t-sabugal-plots", kind: "plain", name: "Walled plots at Sabugal", invented: true,
      note: "Small walled fields, rye strips and lanes east of the town. Slow for formed horse; good cover for skirmishers.",
      points: [[53.4, 38.4], [55.4, 38.2], [56.4, 40], [55.6, 41.6], [53.6, 41.4], [53.6, 40]],
    },
    {
      id: "t-alfaiates-plots", kind: "plain", name: "Rye strips round Alfaiates", invented: true,
      note: "Tilled strips and stone walls round the village. Walls break up a charge; carts keep to the lanes.",
      points: [[85.4, 47.6], [88.6, 46.6], [91.2, 48.6], [91, 52], [88, 53.4], [85.6, 51.6]],
    },
    {
      id: "t-west-upland", kind: "plain", name: "Rolling upland west of the river", invented: true,
      note: "Open rolling pasture with stone walls and a few farms. Good going for all arms; its folds hide a column from the river.",
      points: [[14, 26], [26, 23], [36, 27], [39, 36], [37, 47], [36, 58], [31, 68], [20, 70], [11, 60], [9, 44], [10, 32]],
    },
    {
      id: "t-almeida-plateau", kind: "plain", name: "Plateau towards Almeida",
      note: "Lower, open plateau of rye and rough grazing, cut by the streams. Fast going; nothing to hide a march by day.",
      points: [[57, 3], [70, 2], [86, 4], [92, 14], [86, 25], [72, 27], [61, 23], [57.4, 13]],
    },
    {
      id: "t-guarda-scrub", kind: "wood", name: "Broom and scrub below Guarda", invented: true,
      note: "Broom, heather and stunted oak on the slopes. Hides small parties; a column must keep to the road.",
      points: [[17, 5], [27, 4], [34, 9], [32, 15], [23, 15.4], [17.6, 11]],
    },
    {
      id: "t-border-scrub", kind: "wood", name: "Scrub oak towards Spain", invented: true,
      note: "Scrub oak and cistus between the tracks and the mountain. Slow off the paths; riders are lost to sight in a hundred yards.",
      points: [[78, 58.4], [87, 57], [95, 60], [94.4, 65.4], [85, 66], [78.4, 63.4]],
    },
    {
      id: "t-rocky-knolls", kind: "hills", name: "Rocky knolls", relief: 1, invented: true,
      note: "Granite knolls and boulders on the plateau. Wheels go round them; a look-out on top sees the Almeida road.",
      points: [[72, 14], [77, 13], [80, 17], [77.4, 21], [72.4, 19.6], [70.8, 16.8]],
    },
    {
      id: "t-broken-hills", kind: "hills", name: "Broken hills to the south-west", relief: 1, invented: true,
      note: "Low granite hills with bare outcrops and narrow lanes. Slow for wagons; easy to hold against cavalry.",
      points: [[6, 78], [16, 73], [28, 75], [33, 82], [30, 91], [18, 95], [7, 90]],
    },
    {
      id: "t-south-west-scrub", kind: "wood", name: "Chestnut and scrub", invented: true,
      note: "Chestnut coppice and scrub on the slopes above the river. Good cover for foot; poor for horse.",
      points: [[37, 84], [46, 81], [53, 85], [52, 93], [43, 96], [36, 91]],
    },

    // ── streams, each listed source first and ending on the Côa. None was named in play; all lines are invented. ──
    {
      id: "t-stream-west", kind: "stream", invented: true,
      note: "A stream in a shallow valley behind the rise, running north to the river below Sabugal. Fordable anywhere; soft in places.",
      points: stream([37.4, 61], [38.6, 57], [38.2, 53], [39.4, 49], [39.2, 45], [40.2, 41.4], [40.6, 37.6], [42.2, 33.6], [44.6, 30.8], [47.6, 30.6], [50.2, 32.2]),
    },
    {
      id: "t-stream-hills", kind: "stream", invented: true,
      note: "A hill stream in a narrow glen. Easy for men and horses; the track fords it on rock.",
      points: stream([63, 68.4], [61, 66.6], [59, 66.8], [57.2, 65.4], [55.4, 65.2], [54, 64.2], [52.6, 63.4]),
    },
    {
      id: "t-stream-malcata", kind: "stream", invented: true,
      note: "A mountain stream off the Serra, fast after rain. Its glen is the easiest way up into the mountain.",
      points: stream([81, 71.5], [78.6, 73], [76.6, 75.6], [74.6, 77.4], [72.6, 79.8], [70, 81], [68.4, 82.6], [66.4, 83]),
    },
    {
      id: "t-stream-south-west", kind: "stream", invented: true,
      note: "A stream from the broken hills. Steep banks near the river; easy higher up.",
      points: stream([35, 81], [38, 78.6], [40.6, 76.4], [44, 75], [46.6, 72], [49.6, 70.6], [53.2, 67.8]),
    },
    {
      id: "t-stream-guarda", kind: "stream", invented: true,
      note: "A stream off the Guarda heights, running east in a widening valley. The road keeps near it.",
      points: stream([13, 15.6], [16.6, 16.6], [20, 16], [23.6, 17.8], [27.4, 17.6], [31, 19.2], [35, 18.6], [39, 20], [43, 20.6], [46.6, 22.4], [50.8, 23]),
    },
    {
      id: "t-stream-north-west", kind: "stream", invented: true,
      note: "A small stream across the northern upland. No obstacle except where it drops to the river.",
      points: stream([29, 5], [33, 6.6], [36.6, 6.2], [40, 8.2], [43.6, 8.6], [47, 10.6], [51.6, 12]),
    },
    {
      id: "t-stream-alfaiates", kind: "stream", invented: true,
      note: "A stream draining the upland north-west to the river below Rapoula. Shallow; its valley hides a rider from the road.",
      points: stream([82, 39], [78, 36.6], [74, 36.2], [70, 33.4], [66, 32.6], [62.4, 30], [58.6, 28.6], [55.4, 27], [51.8, 26]),
    },
    {
      id: "t-stream-north-east", kind: "stream", invented: true,
      note: "A plateau stream running west to the river. Easy to cross except in its last mile.",
      points: stream([80, 12], [76, 10], [72, 10.6], [68, 8.6], [64, 9], [60, 7.6], [57, 8], [54.4, 6.5]),
    },
  ],
};

/**
 * What the height grid is built from, besides the features above. The four heights marked "real" are
 * the only ones taken from the real country; see NOTES.md, section 11.
 */
const RELIEF: ReliefSetting = {
  cols: 101, // one height for every whole unit of the grid, so the places at whole numbers fall on it
  rows: 101,
  seed: 1811,
  surface: [
    { x: 2, y: 2, metres: 915 }, // towards Guarda (real: the town stands at about 1,050 m)
    { x: 30, y: 6, metres: 800 },
    { x: 56, y: 3, metres: 752 }, // the plateau towards Almeida (real: 700 to 800 m)
    { x: 80, y: 6, metres: 765 },
    { x: 97, y: 15, metres: 790 },
    { x: 25, y: 25, metres: 810 },
    { x: 50, y: 25, metres: 772 },
    { x: 75, y: 28, metres: 800 },
    { x: 8, y: 50, metres: 815 },
    { x: 30, y: 46, metres: 800 },
    { x: 50, y: 42, metres: 776 }, // round Sabugal (real: about 750 m at the town)
    { x: 70, y: 45, metres: 812 },
    { x: 90, y: 48, metres: 828 },
    { x: 97, y: 62, metres: 850 },
    { x: 60, y: 62, metres: 806 },
    { x: 62, y: 72, metres: 828 },
    { x: 88, y: 82, metres: 952 }, // the Serra da Malcata (real: 1,000 to 1,070 m on top)
    { x: 70, y: 95, metres: 880 },
    { x: 45, y: 80, metres: 820 },
    { x: 20, y: 85, metres: 835 },
    { x: 5, y: 96, metres: 840 },
  ],
  waterLevels: {
    coa: [
      { x: 54, y: 0, metres: 664 },
      { x: 51, y: 30, metres: 704 },
      { x: 50, y: 40, metres: 722 },
      { x: 50, y: 48, metres: 731 },
      { x: 51, y: 60, metres: 745 },
      { x: 54, y: 70, metres: 762 },
      { x: 64, y: 82, metres: 806 },
      { x: 76, y: 90, metres: 862 },
      { x: 83.5, y: 96, metres: 940 },
    ],
  },
  mark: [
    { name: "River at Rapoula", x: 51, y: 30 },
    { name: "River at Sabugal bridge", x: 50, y: 40 },
    { name: "River at the horse ford", x: 50, y: 48 },
    { name: "River at the upper ford", x: 51, y: 60 },
  ],
  caveat: "Ground drawn for the sketch from the campaign's descriptions; only the main heights are real.",
};

const map: WorldInput["map"] = { ...ground, elevation: buildElevation(ground, RELIEF) };

/* ───────────── units ───────────── */

const units: WorldInput["units"] = [
  // ── Charles's brigade ("the Detached Corps" in orders, "Manners's Brigade" to everyone else) ──
  {
    id: "rifles", name: "Riflemen and light infantry", side: "allied", commanderId: "ormsby", playerCommand: true,
    composition: [{ arm: "rifles", men: 430 }],
    placeId: "oak-wood", positionNote: "Standing to among the trees, facing north.",
    posture: "hidden", fatigue: 1, ammoPct: 80, foodDays: 2,
  },
  {
    id: "dragoons-20th", name: "20th Light Dragoons", side: "allied", commanderId: "taylor", playerCommand: true,
    composition: [{ arm: "horse", men: 210 }],
    placeId: "oak-wood", positionNote: "Saddled and standing to their horses, deep in the wood. Includes the ten riders who crossed with Charles.",
    posture: "hidden", fatigue: 1, ammoPct: 85, foodDays: 2,
  },
  {
    id: "mounted-portuguese", name: "Mounted Portuguese", side: "allied", commanderId: "taylor", playerCommand: true,
    composition: [{ arm: "horse", men: 380 }],
    placeId: "oak-wood", positionNote: "Saddled, in the southern half of the wood. Some of their horse lines are nearest the north edge.",
    posture: "hidden", fatigue: 1, ammoPct: 85, foodDays: 2,
  },
  {
    id: "guns", name: "The four guns", side: "allied", commanderId: "taylor", playerCommand: true,
    composition: [{ arm: "gunners", men: 50, guns: 4 }],
    placeId: "oak-wood", positionNote: "Limbered up in a hollow in the middle of the wood. They cannot cross either ford.",
    posture: "hidden", fatigue: 1, ammoPct: 85, foodDays: 2,
  },
  {
    id: "scouts", name: "The scouts", side: "allied", commanderId: "charles", playerCommand: true,
    composition: [{ arm: "horse", men: 50 }],
    placeId: "ridge", positionNote: "Lying up on the ridge above Junot, horses held below the crest. A small look-out on the northern spur watches Sabugal.",
    posture: "watching", fatigue: 2, ammoPct: 90, foodDays: 1,
  },

  // ── allies ──
  {
    id: "sanchez-lancers", echelon: "irregulars", name: "Sánchez's lancers", side: "allied", commanderId: "sanchez",
    composition: [{ arm: "lancers", men: 480 }],
    placeId: "tracks", positionNote: "Scattered in small parties along the tracks. About an hour's ride from the wood once word reaches him.",
    posture: "watching", fatigue: 1, ammoPct: 80, foodDays: 3,
    intent: "Watch the tracks and let the French couriers ride, as Charles asked. His men would rather be taking wagons.",
  },
  {
    id: "wellington-advance", echelon: "army", name: "Wellington's leading divisions", side: "allied", commanderId: "wellington",
    composition: [{ arm: "mixed", men: 14000 }],
    placeId: "barn", positionNote: "About 14,000 up, camped out of sight of the river. Guns were never counted in play.",
    posture: "camped", fatigue: 1, foodDays: 3,
    intent: "Wait for the rest of the army. Attack Reynier at Sabugal on the 28th only if he is still there and a proved infantry ford is in hand.",
  },
  {
    id: "wellington-main", echelon: "army", name: "The rest of Wellington's army", side: "allied", commanderId: "wellington",
    composition: [{ arm: "mixed", men: 24000 }],
    placeId: "west-road", positionNote: "A day's march behind. Due at the barn on the 28th.",
    posture: "marching", fatigue: 1, foodDays: 3,
    intent: "Close up on Wellington by the 28th.",
  },

  // ── the French ──
  {
    id: "french-patrol", echelon: "detachment", name: "French dragoon patrol", side: "french",
    composition: [{ arm: "horse", men: 80 }],
    placeId: "wood-edge", positionNote: "Halted in the open about 400 yards from the brigade, at the end of a line of hoofprints.",
    posture: "watching", fatigue: 2, foodDays: 1,
    intent: "Sent from Sabugal to follow the hoofprints from the horse ford and find out whose they are. The officer has halted and is unsure whether to go in, wait, or ride back with what he has.",
    believes: [
      "There are horses in the wood. He has seen some among the trees.",
      "He does not know how many, or whose: guerrillas or a British outpost.",
      "He has seen no infantry and no guns.",
      "A small party of horsemen crossed the river here yesterday evening.",
    ],
  },
  {
    id: "reynier", name: "Reynier's corps", side: "french", commanderId: "reynier",
    composition: [{ arm: "mixed", men: 9420 }],
    placeId: "sabugal", positionNote: "In and around the town, holding the bridge. No guard upstream. The 80 dragoons of the patrol are his and are counted separately.",
    posture: "camped", fatigue: 2, ammoPct: 80, foodDays: 1,
    intent: "Hold Sabugal and the crossing of the Côa until Junot has gone by towards Alfaiates, then follow him. He is waiting for word of Junot. A report of horsemen crossing upstream made him send one patrol; if it reports a formed enemy he can have infantry at the wood in under two hours.",
    believes: [
      "Junot is still somewhere in the hills and has not yet come through.",
      "There is no formed enemy on the east bank, only guerrillas.",
      "Wellington is following somewhere to the west. He has no sign of an attack being prepared.",
      "The missing couriers were lost to guerrillas, nothing more.",
      "Some horsemen crossed the river upstream yesterday evening. Number and purpose unknown.",
    ],
  },
  {
    id: "junot", name: "Junot's corps", side: "french", commanderId: "junot",
    composition: [{ arm: "mixed", men: 7000 }],
    placeId: "junot-camp", positionNote: "Bivouacked five miles south-east of Sabugal, already beyond Reynier on the way home. Few sentries. Fighting condition not set.",
    posture: "resting", fatigue: 3, ammoPct: 70, foodDays: 1,
    intent: "Rest, then go on by Alfaiates into Spain. He thinks he is through and that the others know it.",
    believes: [
      "He is past Sabugal and the road to Alfaiates is open.",
      "Reynier and Masséna know where he is.",
      "There are guerrillas about on the tracks, and nothing else.",
    ],
  },
  {
    id: "ney", name: "Ney's corps", side: "french", commanderId: "ney",
    composition: [{ arm: "mixed", men: 13000 }],
    placeId: "guarda-road", positionNote: "Rearguard, a day's march north-west of Sabugal.",
    posture: "camped", fatigue: 1, ammoPct: 85, foodDays: 1,
    intent: "Hold the rear until told that the road through Sabugal is clear, then cross the Côa and follow. He is waiting for that word.",
    believes: [
      "Wellington is behind him and will press if he lingers.",
      "The road through Sabugal is not yet clear.",
      "He knows nothing of any enemy east of the Côa beyond guerrillas.",
    ],
  },
  {
    id: "french-reserve", echelon: "division", name: "French cavalry, gunners and staff", side: "french", commanderId: "massena",
    composition: [{ arm: "mixed", men: 4200 }],
    placeId: "massena-hq", positionNote: "Spread along the roads between Ney and Sabugal, with Masséna. Not one body.",
    posture: "marching", fatigue: 3, ammoPct: 70, foodDays: 1,
    intent: "Keep the guns and wagons moving towards Sabugal and Spain.",
    believes: ["The danger is behind, from Wellington. The road home by Sabugal and Alfaiates is open again."],
  },
  {
    id: "drouet", name: "Drouet's corps", side: "french", commanderId: "drouet",
    composition: [{ arm: "mixed", men: 12700 }],
    placeId: "almeida-way", positionNote: "Near Almeida, well to the north, off the sketch.",
    posture: "camped", fatigue: 0, ammoPct: 100, foodDays: 5,
    intent: "Guard Almeida and the road to Ciudad Rodrigo. He sent no strong force south during the raid on Alfaiates and has no orders to.",
    believes: [
      "A British light brigade with Portuguese horse was resting near Trancoso in mid-March; one of his patrols drove it from its camp.",
      "That brigade and Sánchez took the convoy at Alfaiates. He does not know where it is now.",
    ],
  },
];

/* ───────────── people ───────────── */

const people: WorldInput["people"] = [
  {
    id: "charles", name: "Lord Charles Manners", role: "Colonel acting as brigadier, commanding the Detached Corps", side: "allied",
    placeId: "oak-wood", unitId: "dragoons-20th",
    note: "The player's character. Cavalry and intelligence officer, Wellington's eyes east of the Côa. Younger brother of the Duke of Rutland.",
  },
  {
    id: "taylor", name: "Lieutenant Colonel Taylor", role: "Commanding the 20th Light Dragoons; second in command of the brigade", side: "allied",
    placeId: "oak-wood", unitId: "dragoons-20th",
    note: "Steady and exact. He has led the main body since the 22nd, kept it unseen for five days, found the horse ford, and cut the French couriers with Sánchez. Says what he thinks in one sentence.",
  },
  {
    id: "ormsby", name: "Captain Ormsby", role: "Senior captain of the riflemen", side: "allied", invented: true,
    placeId: "oak-wood", unitId: "rifles",
    note: "Waded the river four times in the dark with the shepherd and proved the upper ford. Knows the path to it and the line across it better than anyone.",
  },
  {
    id: "shepherd", name: "The shepherd", role: "Local guide", side: "neutral", invented: true,
    placeId: "oak-wood",
    note: "An old man of the Sabugal hills who swore there was a better ford higher up, and was right. He guided the riflemen to it.",
    hiddenNote: "No private aims were set in play. His name was never given.",
  },
  {
    id: "sanchez", name: "Don Julián Sánchez", role: "Guerrilla leader, about 480 lancers", side: "allied",
    placeId: "tracks", unitId: "sanchez-lancers",
    note: "Ally and friend since 1809; his men saved Charles's life at the Côa in 1810. He is not under Charles's orders, but he has done everything asked of him this month.",
    hiddenNote: "His men follow him for wagons and revenge. A week of waiting before the raid and now letting couriers ride past both grate on them ('My men will think I'm ill'). He will show himself gladly; standing still is what costs him.",
  },
  {
    id: "wellington", name: "Viscount Wellington", role: "Commanding the Allied army", side: "allied",
    placeId: "barn", unitId: "wellington-advance",
    note: "Charles reported to him in the barn on the evening of the 26th and asked for his intent. He wants the French out of Portugal cheaply, and he wants the brigade unfound.",
    hiddenNote: "He means exactly what he said: he would sooner lose Reynier than lose sight of him, and he will not attack before the 28th or without a proved infantry ford. He does not yet know the upper ford is proved or that the brigade has been found.",
  },
  {
    id: "craufurd", name: "Major-General Robert Craufurd", role: "Commanding the Light Division", side: "allied",
    placeId: "barn", unitId: "wellington-advance",
    note: "Prickly equal, respectful since the Côa in 1810. His division would be first over any ford Charles finds.",
  },
  {
    id: "trant", name: "Colonel Nicholas Trant", role: "Charles's right-hand man; holds Coimbra as his base", side: "allied",
    placeId: "far-away",
    note: "Keeps Coimbra, about 1,000 militia in arms, and the food for the burned villages. Must go north at once if the Douro is threatened.",
  },
  {
    id: "beresford", name: "Marshal Beresford", role: "Commanding the Portuguese army", side: "allied",
    placeId: "far-away",
    note: "Old friend from the Cape and Montevideo. Holds the mounted Portuguese on paper; they serve under Charles in the field. Marching to besiege Badajoz.",
    hiddenNote: "He wants the mounted Portuguese known as his corps, and his pride is touchy on the point.",
  },
  {
    id: "silveira", name: "General Silveira", role: "Portuguese commander at Trancoso", side: "allied",
    placeId: "far-away",
    note: "Still sore about Lamego. Gave Charles guides and oats in March, and no men.",
  },
  {
    id: "baccelar", name: "General Manuel Baccelar", role: "Commanding the northern militia", side: "allied",
    placeId: "far-away",
    note: "Rival. Blames Charles for the looting of Lamego and for 110 militiamen dead at the Mondego ford. Will not lend him a man or a mule.",
  },
  {
    id: "harriet", name: "Lady Harriet Manners", role: "Charles's wife", side: "allied",
    placeId: "far-away",
    note: "In Lisbon since 1809, in a house in the Buenos Ayres district. She fed the refugees through the winter by paying them wages, and is trusted by Wellington and the Regency. Charles last had five days with her in July 1809, so far as the story tells. No letter from her reached him in the week before 27 March.",
    hiddenNote: "Her work from mid-March (boats, bread and shoes for Beresford; colours for the mounted Portuguese) is provisional in the household story and is not known to Charles. Treat nothing after 27 March as fixed.",
  },
  {
    id: "john", name: "John, Duke of Rutland", role: "Charles's elder brother", side: "allied",
    placeId: "far-away",
    note: "In England, in government. He manages the family's money and politics. Letters take weeks.",
  },
  {
    id: "reynier", name: "General Reynier", role: "Commanding the French corps at Sabugal", side: "french",
    placeId: "sabugal", unitId: "reynier",
    note: "His corps halted at Sabugal on about the 23rd, and Charles has watched it since. A captain of his staff, taken early in March, gave away the turn south.",
    hiddenNote: "Careless upstream because he thinks only guerrillas are east of the river. Waiting for Junot and puzzled by the silence, but not alarmed.",
  },
  {
    id: "junot", name: "General Junot", role: "Commanding the French corps south-east of Sabugal", side: "french",
    placeId: "junot-camp", unitId: "junot",
    note: "Charles beat him at Vimeiro in 1808 and at the Mondego ford in February. He slipped away in the rain on the 23rd and was found again on the night of the 25th.",
    hiddenNote: "Thinks he is safely through. Whether his corps can still fight has not been set.",
  },
  {
    id: "ney", name: "Marshal Ney", role: "Commanding the French rearguard", side: "french",
    placeId: "guarda-road", unitId: "ney",
    note: "Charles rates him the best of the French marshals, and has left him alone throughout the retreat.",
    hiddenNote: "House rule: he survives this campaign whatever happens. He obeyed the order to turn south and has not broken with Masséna.",
  },
  {
    id: "massena", name: "Marshal Masséna", role: "Commanding the French Army of Portugal", side: "french",
    placeId: "massena-hq", unitId: "french-reserve",
    note: "Turned south for Coria on about 8 March, starved, and turned for home on about 22 March.",
    hiddenNote: "With the cavalry, guns and staff on the roads between Ney and Sabugal. His orders since the couriers began to get through are not set.",
  },
  {
    id: "drouet", name: "General Drouet", role: "Commanding the French corps near Almeida", side: "french",
    placeId: "almeida-way", unitId: "drouet",
    note: "One of his patrols found the brigade's resting camp in mid-March.",
  },
];

/* ───────────── hidden facts ───────────── */

const facts: WorldInput["facts"] = [
  {
    id: "f-order-of-march",
    statement: "Masséna's plan for getting home: Reynier stops at Sabugal and guards the crossing; Junot comes out of the hills and goes by in rear of him towards Alfaiates and Spain; Ney holds the rear near Guarda until Junot is clear, then crosses too. Charles has only guessed at this from where the corps stand.",
    status: "fixed",
    leakMarkers: ["Masséna's plan for getting home", "until Junot is clear", "goes by in rear of him"],
  },
  {
    id: "f-three-waiting",
    statement: "Junot got ahead unseen and nobody on the French side has heard from him since. Reynier is waiting for Junot and wondering where he is. Junot is resting and assumes he has been reported through. Ney is waiting to be told the road is clear.",
    status: "fixed",
    leakMarkers: ["wondering where Junot is", "assumes he has been reported through", "nobody on the French side has heard from him"],
  },
  {
    id: "f-silence-not-alarm",
    statement: "The French did not take the two days of missing couriers as a warning (it was a near thing), and they suspect no formed enemy east of the Côa. Nobody was sent out to hunt for the lost riders.",
    status: "fixed",
    leakMarkers: ["missing couriers as a warning", "silence as a warning", "hunt for the lost riders"],
  },
  {
    id: "f-crossing-seen",
    statement: "Charles's party of about ten was watched as it crossed the horse ford on the evening of 26 March. Who watched, and exactly what was reported at Sabugal, play did not say.",
    status: "fixed",
    leakMarkers: ["watched as it crossed", "was watched crossing the horse ford"],
  },
  {
    id: "f-only-a-patrol",
    statement: "Reynier very nearly sent infantry with the patrol and did not. As of 15:00 nothing is following the dragoons: no infantry is on the track from Sabugal.",
    status: "fixed",
    leakMarkers: ["nothing is following the dragoons", "very nearly sent infantry", "no infantry is on the track"],
  },
  {
    id: "f-patrol-sight",
    statement: "The patrol has seen horses among the trees and nothing else: no riflemen, no guns, no uniforms it can name. Its officer cannot tell whether he has found guerrillas or regular cavalry.",
    status: "fixed",
    leakMarkers: ["no uniforms it can name", "cannot tell whether he has found"],
  },
  {
    id: "f-ford-unknown-to-french",
    statement: "The French pickets heard nothing while the upper ford was being tried. As of 15:00 no Frenchman knows that ford exists.",
    status: "fixed",
    leakMarkers: ["no Frenchman knows that ford", "no Frenchman knows of the upper ford"],
  },
  {
    id: "f-french-condition",
    statement: "Condition of the French on 26–27 March: Reynier hungry but in order; Ney's corps the best and still dangerous; the cavalry and train have horses dying and few guns with full teams; Drouet's corps is the best fed, but many are raw. About 34,000 are in the retreat, plus Drouet.",
    status: "fixed",
    leakMarkers: ["train have horses dying", "few guns with full teams", "best fed, but many are raw"],
  },
  {
    id: "f-ney-obeyed",
    statement: "Ney did not refuse the march south and was not dismissed; he has not broken with Masséna.",
    status: "fixed",
    leakMarkers: ["Ney was not dismissed", "has not broken with Masséna", "did not refuse the march south"],
  },
  {
    id: "f-no-bread-from-bessieres",
    statement: "Bessières did not send plenty of bread to Masséna in March.",
    status: "fixed",
    leakMarkers: ["Bessières did not send", "plenty of bread to Masséna"],
  },
  {
    id: "f-ney-house-rule",
    statement: "House rule: Marshal Ney must not be killed, to protect the wider history. He may be beaten, wounded lightly or embarrassed, never killed or crippled.",
    status: "fixed",
    leakMarkers: ["Ney must not be killed", "never killed or crippled", "protect the wider history"],
  },
  // ── not fixed by play; the referee must fix each before it affects a result ──
  {
    id: "f-junot-condition",
    statement: "UNSET: whether Junot's corps can still fight. Play said only that it is very quiet with few sentries, and that it alone 'might be past fighting'. Charles failed to learn it.",
    status: "unset",
    leakMarkers: ["Junot's corps is past fighting", "Junot's corps is fit to fight"],
  },
  {
    id: "f-why-nobody-moved",
    statement: "UNSET: why Junot and Ney have still not moved by 15:00 although the couriers have been getting through since the night of the 26th.",
    status: "unset",
    leakMarkers: ["the reason neither has moved"],
  },
  {
    id: "f-massena-orders-now",
    statement: "UNSET: what Masséna has actually ordered since the couriers began to arrive again, and exactly where he is.",
    status: "unset",
    leakMarkers: ["Masséna's present orders are", "Masséna's headquarters is at"],
  },
  {
    id: "f-patrol-rider",
    statement: "UNSET: whether the patrol has already sent a rider back to Sabugal.",
    status: "unset",
    leakMarkers: ["rider is already on his way"],
  },
  {
    id: "f-almeida-food",
    statement: "UNSET: how much food Almeida holds. Charles tried twice to learn it and failed.",
    status: "unset",
    leakMarkers: ["days of food in Almeida"],
  },
  {
    id: "f-river-tomorrow",
    statement: "UNSET: whether the Côa falls by the 28th. It did not fall by the 27th.",
    status: "unset",
    leakMarkers: ["the river falls by the 28th", "the Côa falls by the 28th"],
  },
];

/* ───────────── what Charles knows ───────────── */

const beliefs: WorldInput["beliefs"] = [
  {
    id: "b-patrol", holder: "charles", subject: { kind: "unit", id: "french-patrol" },
    statement: "About 80 French dragoons have followed hoofprints to the north edge of the wood and halted 400 yards off. They look unsure.",
    placeId: "wood-edge", strength: { low: 70, best: 80, high: 90 },
    confidence: "certain", basis: "saw", source: "own eyes, and Taylor's pickets",
    observedAt: NOW, learnedAt: NOW, staleAfterHours: 1,
  },
  {
    id: "b-patrol-saw", holder: "charles", subject: { kind: "matter" },
    statement: "Taylor thinks the patrol has seen horses, but not how many.",
    confidence: "probable", basis: "told", source: "Lieutenant Colonel Taylor",
    observedAt: NOW, learnedAt: NOW, staleAfterHours: 1,
  },
  {
    id: "b-hoofprints", holder: "charles", subject: { kind: "matter" },
    statement: "The hoofprints are most likely those of his own party, which crossed at the horse ford yesterday evening.",
    confidence: "probable", basis: "inferred", source: "the line the patrol rode in on",
    observedAt: NOW, learnedAt: NOW, staleAfterHours: 48,
  },
  {
    id: "b-reynier", holder: "charles", subject: { kind: "unit", id: "reynier" },
    statement: "Reynier is still at Sabugal, three miles north, with about 9,500 men and no guard upstream.",
    placeId: "sabugal", strength: { low: 9000, best: 9500, high: 10000 },
    confidence: "certain", basis: "told", source: "his scouts, who have the town in sight",
    observedAt: "1811-03-27T13:00", learnedAt: "1811-03-27T14:00", staleAfterHours: 4,
  },
  {
    id: "b-reynier-reach", holder: "charles", subject: { kind: "matter" },
    statement: "If the patrol reports back, Reynier could have infantry at the wood in under two hours.",
    confidence: "probable", basis: "inferred", source: "his own reckoning of the distance",
    observedAt: NOW, learnedAt: NOW, staleAfterHours: 6,
  },
  {
    id: "b-junot", holder: "charles", subject: { kind: "unit", id: "junot" },
    statement: "Junot is five miles south-east of Sabugal, already beyond Reynier, and has not moved today. About 7,000, a number that comes from counting fires.",
    placeId: "junot-camp", strength: { low: 5500, best: 7000, high: 8500 },
    confidence: "certain", basis: "told", source: "the scouts on the ridge; he counted the fires himself on the night of the 25th",
    observedAt: "1811-03-27T13:00", learnedAt: "1811-03-27T14:00", staleAfterHours: 4,
  },
  {
    id: "b-junot-state", holder: "charles", subject: { kind: "matter" },
    statement: "Junot's men may be worn out: no singing, no horses calling, hardly any sentries. He could not tell whether they were asleep or finished.",
    confidence: "guess", basis: "inferred", source: "what he saw and heard from the ridge",
    observedAt: "1811-03-26T02:00", learnedAt: "1811-03-26T02:00", staleAfterHours: 48,
  },
  {
    id: "b-junot-reach", holder: "charles", subject: { kind: "matter" },
    statement: "Junot could join Reynier within two hours of hearing guns.",
    confidence: "probable", basis: "inferred", source: "his own reckoning of the distance",
    observedAt: "1811-03-26T02:00", learnedAt: "1811-03-26T02:00", staleAfterHours: 48,
  },
  {
    id: "b-ney", holder: "charles", subject: { kind: "unit", id: "ney" },
    statement: "Ney is a day's march to the north-west with about 13,000, and by the last word had not moved.",
    placeId: "guarda-road", strength: { low: 12000, best: 13000, high: 14000 },
    confidence: "probable", basis: "told", source: "Sánchez's riders and Wellington's outposts",
    observedAt: "1811-03-27T07:00", learnedAt: "1811-03-27T12:00", staleAfterHours: 12,
  },
  {
    id: "b-drouet", holder: "charles", subject: { kind: "unit", id: "drouet" },
    statement: "Drouet is near Almeida with about 12,700. This is several days old.",
    placeId: "almeida-way", strength: { low: 11500, best: 12700, high: 13500 },
    confidence: "probable", basis: "told", source: "Sánchez's people, around the 22nd",
    observedAt: "1811-03-22T12:00", learnedAt: "1811-03-22T18:00", staleAfterHours: 48,
  },
  {
    id: "b-drouet-knows", holder: "charles", subject: { kind: "matter" },
    statement: "Drouet knows the brigade exists: one of his patrols found its resting camp in mid-March and it had to fight its way to a new one.",
    confidence: "certain", basis: "told", source: "Taylor's report of the fight",
    observedAt: "1811-03-16T12:00", learnedAt: "1811-03-18T12:00", staleAfterHours: 720,
  },
  {
    id: "b-couriers-stopped", holder: "charles", subject: { kind: "matter" },
    statement: "On the 25th and 26th seven French couriers were stopped and none arrived. Their letters were only about shoes.",
    confidence: "certain", basis: "told", source: "Taylor and Sánchez, and the letters themselves",
    observedAt: "1811-03-26T16:00", learnedAt: "1811-03-26T18:00", staleAfterHours: 720,
  },
  {
    id: "b-couriers-through", holder: "charles", subject: { kind: "matter" },
    statement: "Since last night Sánchez has let the couriers ride, and they have got through.",
    confidence: "certain", basis: "told", source: "Sánchez's messenger",
    observedAt: "1811-03-27T10:00", learnedAt: "1811-03-27T12:00", staleAfterHours: 12,
  },
  {
    id: "b-waiting", holder: "charles", subject: { kind: "matter" },
    statement: "The three corps look as if each is waiting for the next: Reynier at the bridge, Junot beyond him, Ney behind. He has worked this out from where they stand; nobody has told him.",
    confidence: "guess", basis: "inferred", source: "the positions of the three corps",
    observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 24,
  },
  {
    id: "b-reynier-unaware", holder: "charles", subject: { kind: "matter" },
    statement: "Reynier does not seem to know that Junot is only five miles from him.",
    confidence: "probable", basis: "inferred", source: "the stopped couriers and Reynier's stillness",
    observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 24,
  },
  {
    id: "b-wellington", holder: "charles", subject: { kind: "unit", id: "wellington-advance" },
    statement: "Wellington is at the barn on the west bank with about 14,000 up. He means to attack Reynier tomorrow if Reynier stays and there is a proved ford for infantry.",
    placeId: "barn", strength: { low: 13000, best: 14000, high: 15000 },
    confidence: "certain", basis: "told", source: "Wellington himself, in the barn",
    observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 24,
  },
  {
    id: "b-wellington-main", holder: "charles", subject: { kind: "unit", id: "wellington-main" },
    statement: "The rest of Wellington's army is a day behind him. He will have all 38,000 on the 28th.",
    placeId: "west-road", strength: { low: 22000, best: 24000, high: 25000 },
    confidence: "certain", basis: "told", source: "Wellington himself, in the barn",
    observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 24,
  },
  {
    id: "b-sanchez", holder: "charles", subject: { kind: "unit", id: "sanchez-lancers" },
    statement: "Sánchez is on the tracks between Junot and Alfaiates with 480 lancers. He would need about an hour to reach the wood.",
    placeId: "tracks", strength: { low: 460, best: 480, high: 500 },
    confidence: "certain", basis: "told", source: "Sánchez's messenger",
    observedAt: "1811-03-27T10:00", learnedAt: "1811-03-27T12:00", staleAfterHours: 8,
  },
  {
    id: "b-upper-ford", holder: "charles", subject: { kind: "place", id: "upper-ford" },
    statement: "The upper ford, two miles south of the wood, is waist-deep on firm gravel. Infantry and horses can cross. Guns cannot.",
    placeId: "upper-ford",
    confidence: "certain", basis: "told", source: "Captain Ormsby, who waded it four times",
    observedAt: "1811-03-27T04:00", learnedAt: "1811-03-27T05:30", staleAfterHours: 24,
  },
  {
    id: "b-upper-ford-quiet", holder: "charles", subject: { kind: "place", id: "upper-ford" },
    statement: "Ormsby heard no alarm from the French pickets while he was in the water.",
    placeId: "upper-ford",
    confidence: "probable", basis: "told", source: "Captain Ormsby",
    observedAt: "1811-03-27T04:00", learnedAt: "1811-03-27T05:30", staleAfterHours: 12,
  },
  {
    id: "b-horse-ford", holder: "charles", subject: { kind: "place", id: "horse-ford" },
    statement: "At the horse ford, north of the wood, horses can cross but infantry would be chest-deep. No guns.",
    placeId: "horse-ford",
    confidence: "certain", basis: "saw", source: "his own crossing yesterday evening",
    observedAt: "1811-03-26T22:00", learnedAt: "1811-03-26T22:00", staleAfterHours: 24,
  },
  {
    id: "b-river", holder: "charles", subject: { kind: "matter" },
    statement: "The river is still high after the rain of the 23rd. It has not fallen today.",
    confidence: "certain", basis: "saw", source: "own eyes, and Ormsby",
    observedAt: "1811-03-27T05:30", learnedAt: "1811-03-27T05:30", staleAfterHours: 12,
  },
  {
    id: "b-guns-trapped", holder: "charles", subject: { kind: "matter" },
    statement: "The four guns cannot cross the river anywhere he knows of. Their only way out is south into the hills.",
    confidence: "certain", basis: "told", source: "Ormsby and Taylor",
    observedAt: "1811-03-27T05:30", learnedAt: "1811-03-27T05:30", staleAfterHours: 24,
  },
  {
    id: "b-way-out", holder: "charles", subject: { kind: "place", id: "south-hills" },
    statement: "If the brigade is found, its way out as a whole is south into the hills.",
    placeId: "south-hills",
    confidence: "probable", basis: "inferred", source: "the breakout plan agreed with his commanders last night",
    observedAt: "1811-03-26T23:30", learnedAt: "1811-03-26T23:30", staleAfterHours: 24,
  },
  {
    id: "b-wellington-not-told", holder: "charles", subject: { kind: "person", id: "wellington" },
    statement: "Wellington has not yet been told that the upper ford is proved, or that the brigade has been found. Nothing has moved by day.",
    confidence: "certain", basis: "saw", source: "his own orders",
    observedAt: NOW, learnedAt: NOW, staleAfterHours: 6,
  },
  {
    id: "b-turn-south", holder: "charles", subject: { kind: "person", id: "massena" },
    statement: "Masséna turned south for Coria and Plasencia on about 8 March, hoping for food and a place beside Soult. Hunger turned him back about the 22nd, and he is now trying to get home by Sabugal and Alfaiates.",
    confidence: "probable", basis: "told", source: "a captured captain of Reynier's staff, and what has happened since",
    observedAt: "1811-03-22T12:00", learnedAt: "1811-03-22T12:00", staleAfterHours: 720,
  },
  {
    id: "b-badajoz", holder: "charles", subject: { kind: "matter" },
    statement: "Badajoz fell on 14 March. Beresford must besiege it, and Wellington wants to turn south to help.",
    confidence: "certain", basis: "told", source: "Wellington",
    observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 720,
  },
];

/* ───────────── letters ───────────── */

const letters: WorldInput["letters"] = [
  {
    id: "l-wellington-0313", from: "wellington", to: "charles",
    writtenAt: "1811-03-13T09:00", dueAt: "1811-03-13T21:00", arrivedAt: "1811-03-13T21:00", status: "arrived",
    summary: "Wellington approves waiting a week before shutting the bread road. Charles is his eyes first.",
    body: "I have no desire to fight for what hunger will give me. Let him go well into the hills. But you are my eyes first. If he turns towards me, I must know it the same day.",
  },
  {
    id: "l-charles-0325", from: "charles", to: "wellington",
    writtenAt: "1811-03-24T18:00", dueAt: "1811-03-25T06:00", arrivedAt: "1811-03-25T06:00", status: "arrived",
    summary: "Charles reports Reynier halted at Sabugal and that he has lost Junot.",
    body: "Reynier is at Sabugal, about 9,500, and has posted no guard upstream. Ney is a day behind him. I have lost General Junot. He may be one mile from Reynier, or fifteen. I would not attack until I can tell you which.",
  },
  {
    id: "l-wellington-0325", from: "wellington", to: "charles",
    writtenAt: "1811-03-25T08:00", dueAt: "1811-03-25T16:00", arrivedAt: "1811-03-25T16:00", status: "arrived",
    summary: "Wellington would like to meet Reynier alone, cannot be up before the 27th, and asks Charles to find Junot.",
    body: "I should very much like to meet General Reynier by himself. I cannot be up before the 27th. Be so good as to find General Junot.",
  },
  {
    id: "l-charles-0326", from: "charles", to: "wellington",
    writtenAt: "1811-03-26T08:00", dueAt: "1811-03-26T19:00", arrivedAt: "1811-03-26T19:00", status: "arrived",
    summary: "Charles reports Junot found, five miles south-east of Reynier. He carried it to the barn himself.",
    body: "Junot is five miles south-east of Reynier, with about 7,000. He could join him within two hours of hearing guns. I don't know if his men can fight. Neither knows that he is cut off from the other. The river is still high, and the upper ford is not proved.",
  },
];

/* ───────────── intent, orders, background ───────────── */

const intent: WorldInput["intent"] = {
  from: "wellington",
  givenAt: "1811-03-26T20:00",
  headline: "I don't need to beat Masséna. I need to be rid of him.",
  points: [
    "The aim: the French out of Portugal, soon and cheaply.",
    "Why: Badajoz has fallen, and he must help Beresford take it back.",
    "If there is a chance: one blow at Reynier on the 28th, with the whole army and a proved ford that infantry can use. If Reynier has gone by then, he will not weep.",
    "What he will not do: attack early with half an army, or fight a great battle.",
    "Reynier is not to be held at the price of the brigade. 'I'd sooner lose Reynier than lose sight of him.'",
    "What he wants from Charles: a good ford, warning of any French move, and a brigade that has not been found. Charles is the only officer he has on the east bank.",
  ],
};

const standingOrders: string[] = [
  "The brigade stays hidden in the oak wood: no fires, no movement by day, no shot fired without Charles's or Taylor's order.",
  "Charles stays with the brigade and in touch with every commander. He does not ride off on errands himself.",
  "On an alarm the brigade is to be in the saddle and under arms within half an hour. It is so now.",
  "Breakout plan, agreed with every commander on the night of the 26th: if found in strength, concentrate and go south into the hills, guns with the column.",
  "The scouts on the ridge watch Junot and Reynier and send word at once if either moves.",
  "Sánchez lets the French couriers pass and keeps to the tracks between Junot and Alfaiates.",
  "The upper ford is for the brigade first and Wellington's infantry second. Nobody goes near it by day without orders.",
  "Wellington is to know of any French move the same day. Charles is his eyes before he is anything else.",
];

const background = `**Who he is.** Lord Charles Manners, younger brother of the Duke of Rutland. A cavalry and intelligence officer who made his name in India, at the Cape and on the River Plate, and since 1808 in Portugal. He is a colonel acting as brigadier. Orders call his command the Detached Corps; everyone else says Manners's Brigade. Wellington uses him as his eyes.

**His gifts.** Charles is close to superhuman as a soldier and a gatherer of intelligence. His eyesight is extraordinary: he sees, counts and recognises at distances and in light where other men see nothing. He tracks and reads ground the same way. He speaks and understands the languages of the Peninsula and of the enemy, and he reads people and the workings of a camp, a court or a village at a glance. Anything that rests on his own eyes, tracking, languages or reading of people very seldom fails. Horses, weather, rivers and the enemy's own choices are no kinder to him than to anyone else. He is too tall to pass unnoticed, so disguise and blending into a crowd are harder for him than for other men.

**How he commands.** By intent. He says what he wants done and why, and trusts capable subordinates with the how: Taylor of the 20th Light Dragoons, Captain Ormsby of the riflemen, Trant at Coimbra, and his ally Don Julián Sánchez. He puts supply before glory and professionals before savages. He keeps his promises, shows his accounts, and keeps a book of the names of his dead. His fault is a love of the fight; he has learned to sit one out when ordered. He bluffs, but he stays in uniform and never passes as a spy.

**The brigade.** The 20th Light Dragoons, the mounted Portuguese he raised from Trant's militia, riflemen and light infantry, and four guns. It held Masséna at the Mondego for three days in February. It marched from Trancoso about 1,280 strong and is now about 1,120.

**The last three weeks.**
- *5 to 11 March.* Charles rode ahead with fifty men. Silveira, still sore about Lamego, gave him guides and oats. A captured captain of Reynier's staff told him that Masséna was not going home: he was turning south through the mountains for Coria and Plasencia, hoping for food and a place beside Soult.
- *11 to 18 March.* Wellington agreed to let Masséna go deep into the hills before the bread road was shut. Charles met Sánchez and the band leaders in a shepherd's hut and divided the work. One of Drouet's patrols found the resting brigade, which had to fight its way to a new camp. The villages round Coria were stripped before the warning reached them, and two burned. Badajoz fell on the 14th.
- *18 to 22 March.* Charles and Sánchez shut the road at Alfaiates and took about sixty wagons, while the riflemen and guns held the ford at Rapoula. It cost 130 men. Within days Reynier's men were eating acorns, and Masséna turned for home.
- *22 to 25 March.* Charles watched the retreat with the scouts while Taylor took the brigade up the east bank of the Côa to look for fords. Reynier halted at Sabugal. In the rain of the 23rd Charles lost Junot. Taylor found only a ford for horses.
- *25 and 26 March.* Charles found Junot again: five miles south-east of Reynier, already beyond him. Taylor and Sánchez stopped seven couriers. That evening Charles rode to Wellington's barn and asked what he wanted. Then he rode back across the river to his men.
- *Night of the 26th.* Captain Ormsby and a shepherd proved the upper ford. Sánchez began letting the couriers through.

**Where that leaves him.** The brigade is on the east bank with Reynier three miles north, Junot a few miles east, and a high river at its back. Part of that was bad luck and part was a mistake: when Junot vanished, the brigade should have gone to the west bank.

**Home.** His wife, Lady Harriet, is in Lisbon, where she fed the refugees through the winter. His brother John manages the family's money and politics in England. Letters take days from Lisbon and weeks from England.`;

const hiddenBackground = `REFEREE ONLY.

**The enemy's situation.** About 34,000 French are in the retreat, plus Drouet's 12,700 near Almeida. Masséna's plan is a queue: Reynier (9,500 including the patrol) holds Sabugal and the Côa crossing; Junot (7,000) comes out of the hills and goes by in rear of him towards Alfaiates and Spain; Ney (13,000) holds the rear a day to the north-west until Junot is clear. The cavalry, guns and staff (4,200) are strung along the roads with Masséna, horses dying, few guns with full teams. Junot got ahead unseen and is already beyond Reynier; nobody has heard from him since. For two days Taylor and Sánchez stopped every courier (seven; the letters were only about shoes), so each general waited for the next. The French did not take the silence as a warning, by one point on the dice. Couriers have been passing again since the night of the 26th. Why Junot and Ney have still not moved is NOT SET: fix it before it matters, and prefer a dull reason (letters take time; orders are being written) to a dramatic one.

**The patrol.** Charles's party was watched crossing the horse ford on the evening of the 26th. Reynier sent 80 dragoons to follow the tracks; he very nearly sent infantry too and did not. The patrol has seen horses among the trees, not how many, and nothing else. It is unsure. Whether a rider has already gone back is NOT SET. If the patrol reports a formed enemy, Reynier can have infantry at the wood in under two hours, and any general alarm sends him back towards Junot straight over the brigade.

**What the French believe.** No formed enemy east of the Côa, only guerrillas. Drouet alone knows the brigade exists (mid-March) but not where it is. No Frenchman knows of the upper ford.

**Not set.** Junot's fighting condition; Masséna's present orders and exact place; Almeida's food; whether the river falls by the 28th. Do not invent secrets beyond these.

**Wellington.** 14,000 at the barn, 24,000 a day behind, all up on the 28th. He will attack Reynier on the 28th only if Reynier is still there and an infantry ford is proved. He does not yet know the ford is proved or that the brigade is found. He will not be drawn into a great battle.

**House rule.** Marshal Ney must not be killed, to protect the wider history. Beat him, embarrass him, never kill or cripple him. The player also prefers to leave Ney alone.

**The household.** Lady Harriet's story has run ahead to early April and assumes Charles gets clear. Everything in it after 27 March is provisional and is not known to Charles. No letter from her is in transit in play.

**Tone.** Short, dry, humane. Dialogue in a line or two. Real costs: villages burn, good men drown at fords. Subordinates are competent and say so when the commander is about to make a mistake; the player was angry when a risky plan was offered without a warning. Enemies act from what they know, not from what the player knows. Never tell the player a thing Charles could not know; when asked out of character, keep the two clearly apart. Luck is real in both directions. Numbers are estimates and should be spoken as such.`;

export const rawWorld: WorldInput = {
  campaignId: "manners-1811",
  campaignName: "Manners's Brigade, spring 1811",
  version: 0,
  now: NOW,
  // Play said darkness is "about three and a half hours away" at 15:00. See NOTES.md.
  sunset: "18:30",
  sunrise: "06:15",
  player: { personId: "charles", placeId: "oak-wood", unitId: "dragoons-20th" },
  map,
  places,
  routes,
  units,
  people,
  facts,
  beliefs,
  letters,
  intent,
  standingOrders,
  background,
  hiddenBackground,
  // The wider pictures: the Peninsula and the war as an informed Allied officer would know them. See NOTES.md, section 12.
  theatre: rawTheatre,
  strategic: rawStrategic,
};

/* ───────────── the opening decision ───────────── */

export const rawSituation: SituationInput = {
  headline: "A French patrol has found the wood",
  recap:
    "Hunger has turned Masséna's army for home, and it is trying to get out of Portugal past Sabugal. Charles's brigade has spent five days hidden on the east bank of the Côa, finding Wellington a ford, with Reynier three miles to the north and Junot a few miles to the east. Wellington means to strike Reynier tomorrow if he stays, but wants above all a brigade that has not been found; and at three this afternoon about eighty French dragoons followed a line of hoofprints to the edge of the trees.",
  scene: `**The oak wood, east bank of the Côa. Wednesday 27 March 1811, three in the afternoon.**

The dragoons came up the track from the horse ford at a walk, heads down, reading the mud. Now they sit their horses in the open, four hundred yards off, and look at the trees. One of them is pointing.

Behind Charles the wood is full of men holding their breath. The brigade was under arms within the half hour: riflemen flat among the roots, a horse-holder to every four horses, the guns limbered in the hollow.

> **Taylor:** "They've seen horses. I don't think they've seen how many."
>
> **Ormsby:** "The ford's two miles south, my lord. Waist-deep, good gravel. I can have the Rifles over it inside the hour. Not the guns. Never the guns."

Reynier is still at Sabugal, three miles north. Neither Junot nor Ney has stirred all day, though the couriers are riding again. It will be dark in about three and a half hours.`,
  knows: [
    "The patrol is about 80 dragoons, halted 400 yards from the north edge of the wood.",
    "His men in the wood: 430 riflemen, 590 horsemen and four guns with their 50 gunners. Another 50 horsemen, the scouts, are on the ridge above Junot. All are under arms and ready.",
    "The upper ford, two miles south, is proved: waist-deep on firm gravel. Infantry and horses can cross. Guns cannot.",
    "The horse ford, north of the wood, takes horses only. The river is still high.",
    "Reynier is at Sabugal, three miles north, with about 9,500 and no guard upstream.",
    "Junot is five miles south-east of Sabugal with about 7,000 by the count of his fires. He has not moved.",
    "Sánchez has 480 lancers on the tracks between Junot and Alfaiates, about an hour away. He is letting the couriers through.",
    "Wellington is at the barn on the west bank with about 14,000, and will have 38,000 tomorrow. He means to attack Reynier then, if Reynier stays and there is a ford for his infantry.",
    "Wellington has not yet been told that the ford is proved, or that the brigade has been found.",
    "It will be dark in about three and a half hours.",
  ],
  suspects: [
    "The patrol has seen horses but not how many (Taylor's view).",
    "The hoofprints are those of his own party, from the crossing yesterday evening.",
    "If the patrol reports back, Reynier could have infantry here in under two hours.",
    "Ney is still a day to the north-west with about 13,000. That is this morning's word.",
    "Drouet is still near Almeida. That is several days old.",
    "The three French corps are each waiting for the next to move.",
    "Junot's men may be worn out. It is a guess from the silence of their camp.",
  ],
  unknown: [
    "Whether the patrol has already sent a man back to Sabugal.",
    "Whether anything is coming up behind the patrol.",
    "Why Junot and Ney are still where they were, now that their letters are getting through.",
    "Whether Junot's men can still fight.",
    "What Masséna has told his generals to do, and where he is.",
    "Whether the French have looked at the upper ford since dawn.",
    "Whether the river will be lower tomorrow.",
  ],
  options: [
    {
      key: "A",
      title: "Everyone crosses now",
      plan: "The whole brigade goes south to the upper ford and over to the west bank at once. The guns are spiked and left.",
      gain: "The brigade is safe by five.",
      risk: "The guns are lost, nobody is left watching on the east bank, and the French may follow and find the ford.",
    },
    {
      key: "B",
      title: "Surround the patrol",
      plan: "Draw the dragoons into the trees or close round them, and take all eighty without a shot.",
      gain: "It could buy the whole night.",
      risk: "One shot or one escaped rider brings Reynier. A patrol that never comes home is a warning too.",
    },
    {
      key: "C",
      title: "Have Sánchez show himself",
      plan: "Send for Sánchez. His lancers show themselves near the wood and ride off south, so the patrol has an answer for its hoofprints.",
      gain: "The French may think they have found only guerrillas.",
      risk: "He needs an hour to get here, and the patrol may not wait an hour.",
    },
    {
      key: "D",
      title: "Break out south",
      plan: "The brigade moves off together into the hills to the south, guns and all, as the breakout plan lays down.",
      gain: "He keeps everything together, guns included.",
      risk: "He is out of reach when Wellington attacks, and the ford is left unwatched.",
    },
    {
      key: "E",
      title: "Riflemen cross now and hold the ford",
      plan: "The riflemen march for the upper ford at once, cross, and hold the far bank. The horsemen screen them from the patrol and stand ready to follow. The guns are hidden where they are.",
      gain: "The slowest men get out first, and Wellington keeps his ford.",
      risk: "The guns must be hidden, and the brigade is split for an hour.",
    },
  ],
  recommendation: {
    key: "E",
    speaker: "Lieutenant Colonel Taylor",
    why: "It gets the men who can't outrun cavalry across first, and it saves the ford for tomorrow.",
  },
};
