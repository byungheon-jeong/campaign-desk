/**
 * Sample wider pictures for the built-in mock (?mock=1): a theatre and a strategic picture.
 * Everything here is demonstration data drawn roughly by hand. The real sheets come from the
 * campaign's own content through the server.
 */
import type { PlayerView, Strategic, Theatre } from "@desk/contracts";

type LL = [number, number];

/* ---- a peninsula, roughly ---- */
const BOUNDS = { west: -10.2, south: 35.7, east: 4.3, north: 44.5 };
const MAINLAND: LL[] = [
  [-9.3, 43.0], [-9.0, 43.3], [-8.2, 43.65], [-7.7, 43.75], [-7.0, 43.58], [-5.7, 43.62], [-4.5, 43.42], [-3.8, 43.47], [-2.9, 43.38], [-1.8, 43.36],
  [-1.48, 43.62], [-1.28, 44.2], [-1.2, 44.9], [4.6, 44.9], [4.6, 43.42], [4.0, 43.52], [3.5, 43.28], [3.05, 43.0], [3.05, 42.55], [3.3, 42.3], [3.2, 41.9],
  [2.2, 41.35], [1.2, 41.08], [0.87, 40.72], [0.45, 40.3], [0.0, 39.9], [-0.3, 39.45], [-0.15, 39.0], [0.2, 38.75], [-0.5, 38.32], [-0.7, 37.62], [-1.5, 37.3],
  [-1.9, 36.95], [-2.2, 36.72], [-2.45, 36.83], [-3.5, 36.72], [-4.4, 36.7], [-5.0, 36.45], [-5.35, 36.13], [-5.6, 36.0], [-6.05, 36.2], [-6.3, 36.53],
  [-6.4, 36.8], [-6.95, 37.2], [-7.4, 37.18], [-7.9, 37.0], [-8.6, 37.1], [-8.98, 37.02], [-8.8, 37.9], [-8.75, 38.4], [-9.2, 38.42], [-9.1, 38.68],
  [-9.48, 38.75], [-9.4, 39.35], [-9.05, 39.7], [-8.9, 40.15], [-8.7, 40.7], [-8.65, 41.15], [-8.85, 41.9], [-8.9, 42.5], [-9.3, 43.0],
];
const MAJORCA: LL[] = [[2.35, 39.6], [3.1, 39.95], [3.45, 39.7], [3.1, 39.3], [2.7, 39.45], [2.35, 39.6]];
const IBIZA: LL[] = [[1.2, 38.95], [1.5, 39.1], [1.62, 38.98], [1.4, 38.85], [1.2, 38.95]];
const AFRICA: LL[] = [[-6.3, 35.5], [-5.92, 35.8], [-5.4, 35.92], [-5.2, 35.6], [-4.6, 35.3], [-3.5, 35.2], [-3.5, 35.0], [-6.3, 35.0], [-6.3, 35.5]];

function inside(ring: LL[], lon: number, lat: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if (a[1] > lat !== b[1] > lat && lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
function nearLine(run: LL[], lon: number, lat: number): { d: number; t: number } {
  let d = Infinity, t = 0;
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i]!, b = run[i + 1]!;
    const vx = (b[0] - a[0]) * 0.77, vy = b[1] - a[1], px = (lon - a[0]) * 0.77, py = lat - a[1];
    const k = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy || 1)));
    const dd = Math.hypot(px - vx * k, py - vy * k);
    if (dd < d) { d = dd; t = (i + k) / (run.length - 1); }
  }
  return { d, t };
}
function hash(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function soft(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * sx, b = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * sx;
  return a + (b - a) * sy;
}
const noise = (x: number, y: number) => (soft(x, y) + soft(x * 0.6 + y * 0.8 + 17, y * 0.6 - x * 0.8 + 5)) / 2;

/** Ranges as crest lines with a height and a half-width in degrees. */
const RANGES: Array<{ run: LL[]; h: number; w: number }> = [
  { run: [[-7.2, 43.0], [-5.0, 43.05], [-2.6, 43.0]], h: 1500, w: 0.42 },
  { run: [[-1.6, 43.0], [0.6, 42.65], [3.0, 42.4]], h: 2100, w: 0.45 },
  { run: [[-7.9, 40.2], [-7.3, 40.45]], h: 900, w: 0.3 },
  { run: [[-6.6, 40.3], [-5.3, 40.3], [-3.6, 41.0]], h: 1200, w: 0.36 },
  { run: [[-3.2, 42.2], [-1.9, 41.0], [-1.0, 40.2]], h: 1000, w: 0.5 },
  { run: [[-6.8, 38.0], [-4.8, 38.3], [-3.0, 38.45]], h: 500, w: 0.4 },
  { run: [[-5.2, 36.8], [-3.3, 37.05], [-2.0, 37.6]], h: 1700, w: 0.4 },
  { run: [[-7.9, 42.4], [-6.9, 42.2]], h: 800, w: 0.5 },
  { run: [[1.8, 44.9], [3.4, 44.3]], h: 900, w: 0.5 },
];
const BASINS: Array<{ run: LL[]; w: number; depth: number }> = [
  { run: [[-2.6, 42.5], [-0.9, 41.65], [0.6, 41.0]], w: 0.5, depth: 0.75 },
  { run: [[-6.3, 36.9], [-4.8, 37.85], [-3.6, 38.0]], w: 0.45, depth: 0.85 },
  { run: [[-9.0, 38.9], [-7.6, 39.6]], w: 0.45, depth: 0.7 },
  { run: [[-6.4, 41.45], [-3.8, 41.65]], w: 0.5, depth: 0.25 },
];

function sampleRelief(): NonNullable<Theatre["relief"]> {
  const cols = 132, rows = 92;
  const rings = [MAINLAND, MAJORCA, IBIZA, AFRICA];
  const coastRun = [...MAINLAND];
  const heights: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lon = BOUNDS.west + ((BOUNDS.east - BOUNDS.west) * c) / (cols - 1);
      const lat = BOUNDS.north - ((BOUNDS.north - BOUNDS.south) * r) / (rows - 1);
      if (!rings.some((ring) => inside(ring, lon, lat))) { heights.push(-50); continue; }
      const shore = inside(MAINLAND, lon, lat) ? nearLine(coastRun, lon, lat).d : 0.15;
      // A high tableland that falls to the coast, lower in France and by the western sea.
      const table = lat > 43.4 ? 180 : 700 - Math.max(0, -7.2 - lon) * 260;
      let h = 25 + Math.max(60, table) * (1 - Math.exp(-((shore / 0.75) ** 1.3)));
      for (const b of BASINS) { const n = nearLine(b.run, lon, lat); h *= 1 - b.depth * Math.exp(-((n.d / b.w) ** 2)); }
      for (const g of RANGES) {
        const n = nearLine(g.run, lon, lat);
        h += g.h * Math.exp(-((n.d / g.w) ** 2)) * (0.75 + 0.5 * noise(lon * 2.3, lat * 2.3)) * Math.min(1, shore / 0.25 + 0.3);
      }
      h += (noise(lon * 3.1 + 9, lat * 3.1) - 0.5) * 160 * Math.min(1, shore / 0.5) + (noise(lon * 7 + 3, lat * 7 + 40) - 0.5) * 70 * Math.min(1, shore / 0.5);
      heights.push(Math.max(5, Math.round(h)));
    }
  }
  return { cols, rows, heights, credit: "Relief invented for the demonstration" };
}

export const mockTheatre: Theatre = {
  title: "The Peninsula, end of March 1811",
  asOf: "1811-03-27T15:00",
  caveat: "As an officer at headquarters would understand it. Sample data.",
  bounds: BOUNDS,
  coast: [MAINLAND, MAJORCA, IBIZA, AFRICA],
  borders: [
    { name: "Portugal and Spain", points: [[-8.85, 41.87], [-8.2, 42.1], [-8.1, 41.85], [-7.2, 41.9], [-6.6, 41.95], [-6.2, 41.6], [-6.9, 41.03], [-6.8, 40.3], [-7.0, 39.7], [-7.5, 39.65], [-7.0, 39.1], [-7.0, 38.2], [-7.5, 37.6], [-7.4, 37.2]] },
    { name: "France and Spain", points: [[-1.78, 43.35], [-1.4, 43.1], [-0.7, 42.9], [0.7, 42.7], [1.8, 42.45], [3.15, 42.43]] },
  ],
  rivers: [
    { name: "Tagus", points: [[-9.1, 38.7], [-8.75, 39.05], [-8.4, 39.35], [-7.5, 39.65], [-6.9, 39.7], [-5.5, 39.8], [-4.02, 39.87], [-3.0, 40.3], [-2.0, 40.5]] },
    { name: "Douro", points: [[-8.65, 41.14], [-7.8, 41.15], [-6.95, 41.03], [-6.2, 41.5], [-5.75, 41.5], [-4.72, 41.6], [-3.7, 41.67], [-2.6, 41.78]] },
    { name: "Ebro", points: [[0.85, 40.72], [0.5, 41.2], [-0.88, 41.65], [-1.6, 42.07], [-2.45, 42.47], [-3.5, 42.8]] },
    { name: "Guadiana", points: [[-7.4, 37.2], [-7.5, 38.2], [-7.0, 38.88], [-6.35, 38.92], [-5.0, 39.0], [-3.9, 39.0]] },
    { name: "Guadalquivir", points: [[-6.35, 36.8], [-6.0, 37.38], [-4.78, 37.88], [-3.8, 38.0], [-3.0, 38.0]] },
    { name: "Mondego", points: [[-8.85, 40.15], [-8.42, 40.2], [-7.8, 40.4], [-7.4, 40.6]] },
    { name: "Côa", points: [[-7.1, 40.3], [-7.05, 40.5], [-6.93, 40.75], [-7.08, 41.07]] },
  ],
  relief: sampleRelief(),
  labels: [
    { text: "Pyrenees", lon: 0.4, lat: 42.72, kind: "range" },
    { text: "Cantabrian Mountains", lon: -5.0, lat: 43.08, kind: "range" },
    { text: "Sierra de Gredos", lon: -5.2, lat: 40.28, kind: "range" },
    { text: "Sierra Morena", lon: -4.9, lat: 38.3, kind: "range" },
    { text: "Sierra Nevada", lon: -3.2, lat: 37.08, kind: "range" },
    { text: "Serra da Estrela", lon: -7.6, lat: 40.32, kind: "range" },
    { text: "Old Castile", lon: -4.3, lat: 41.95, kind: "region" },
    { text: "La Mancha", lon: -3.2, lat: 39.3, kind: "region" },
    { text: "Andalusia", lon: -4.6, lat: 37.45, kind: "region" },
    { text: "Estremadura", lon: -6.2, lat: 39.35, kind: "region" },
    { text: "Aragon", lon: -0.6, lat: 41.1, kind: "region" },
    { text: "Catalonia", lon: 1.6, lat: 41.85, kind: "region" },
    { text: "Galicia", lon: -8.0, lat: 42.9, kind: "region" },
    { text: "PORTUGAL", lon: -8.2, lat: 39.75, kind: "country" },
    { text: "SPAIN", lon: -2.6, lat: 40.75, kind: "country" },
    { text: "FRANCE", lon: 1.2, lat: 43.9, kind: "country" },
    { text: "Atlantic Ocean", lon: -9.6, lat: 41.0, kind: "sea" },
    { text: "Bay of Biscay", lon: -4.2, lat: 44.1, kind: "sea" },
    { text: "Mediterranean Sea", lon: 1.6, lat: 38.2, kind: "sea" },
  ],
  places: [
    { id: "lisbon", name: "Lisbon", lon: -9.14, lat: 38.72, kind: "capital", held: "allied", note: "The army's base and the seat of the Regency. Everything comes in by sea here." },
    { id: "torres", name: "Torres Vedras", lon: -9.26, lat: 39.09, kind: "fortress", held: "allied", note: "The Lines that stopped Masséna in October. Still manned by militia." },
    { id: "oporto", name: "Oporto", lon: -8.62, lat: 41.15, kind: "port", held: "allied" },
    { id: "coimbra", name: "Coimbra", lon: -8.42, lat: 40.21, kind: "town", held: "allied", note: "Hospitals and stores on the line of supply." },
    { id: "sabugal", name: "Sabugal", lon: -7.09, lat: 40.35, kind: "town", held: "contested", note: "Reynier's corps is here, behind the Côa. Wellington's leading divisions face it." },
    { id: "almeida", name: "Almeida", lon: -6.9, lat: 40.72, kind: "fortress", held: "french", note: "A French garrison, short of food." },
    { id: "rodrigo", name: "Ciudad Rodrigo", lon: -6.53, lat: 40.6, kind: "fortress", held: "french", note: "Masséna's nearest magazine. The road to it is the line of his retreat." },
    { id: "salamanca", name: "Salamanca", lon: -5.66, lat: 40.97, kind: "city", held: "french" },
    { id: "elvas", name: "Elvas", lon: -7.16, lat: 38.88, kind: "fortress", held: "allied" },
    { id: "badajoz", name: "Badajoz", lon: -6.97, lat: 38.88, kind: "fortress", held: "french", note: "Surrendered to Soult on 11 March. Beresford is sent to take it back." },
    { id: "madrid", name: "Madrid", lon: -3.7, lat: 40.42, kind: "capital", held: "french", note: "King Joseph's court." },
    { id: "seville", name: "Seville", lon: -5.98, lat: 37.39, kind: "city", held: "french", note: "Soult's headquarters." },
    { id: "cadiz", name: "Cádiz", lon: -6.29, lat: 36.53, kind: "port", held: "allied", note: "Seat of the Cortes. Besieged from the land since February 1810, supplied by sea." },
    { id: "gibraltar", name: "Gibraltar", lon: -5.35, lat: 36.14, kind: "fortress", held: "allied" },
    { id: "burgos", name: "Burgos", lon: -3.7, lat: 42.34, kind: "city", held: "french", note: "On the great road from France." },
    { id: "zaragoza", name: "Zaragoza", lon: -0.88, lat: 41.65, kind: "city", held: "french" },
    { id: "tarragona", name: "Tarragona", lon: 1.25, lat: 41.12, kind: "port", held: "allied", note: "The last great Spanish fortress in Catalonia." },
    { id: "valencia", name: "Valencia", lon: -0.38, lat: 39.47, kind: "city", held: "allied" },
    { id: "bayonne", name: "Bayonne", lon: -1.47, lat: 43.49, kind: "port", held: "french", note: "Where every French convoy and reinforcement enters Spain." },
    { id: "banos", name: "Pass of Baños", lon: -5.86, lat: 40.32, kind: "pass", held: "neutral", note: "The way between Old Castile and Estremadura." },
  ],
  roads: [
    { name: "The great road from France", points: [[-1.47, 43.49], [-1.8, 43.3], [-2.67, 42.85], [-3.7, 42.34], [-4.72, 41.65], [-4.0, 40.95], [-3.7, 40.42]] },
    { points: [[-4.72, 41.65], [-5.66, 40.97], [-6.53, 40.6], [-6.9, 40.72]] },
    { points: [[-6.53, 40.6], [-7.09, 40.35], [-7.5, 40.28], [-8.42, 40.21], [-8.75, 39.75], [-9.14, 38.72]] },
    { points: [[-9.14, 38.72], [-8.0, 38.8], [-7.16, 38.88], [-6.97, 38.88], [-6.35, 38.92], [-5.0, 39.45], [-4.02, 39.87], [-3.7, 40.42]] },
    { points: [[-6.97, 38.88], [-6.2, 38.2], [-5.98, 37.39], [-6.1, 36.75]] },
    { points: [[-3.7, 40.42], [-3.5, 38.75], [-4.78, 37.88], [-5.98, 37.39]] },
    { points: [[-3.7, 40.42], [-2.2, 41.1], [-0.88, 41.65], [0.62, 41.62], [1.25, 41.12], [2.17, 41.38]] },
  ],
  forces: [
    { id: "f-wellington", name: "Wellington's army", side: "allied", commander: "Lord Wellington", strengthText: "about 38,000", lon: -7.42, lat: 40.36, stance: "advancing",
      heading: [[-7.09, 40.36], [-6.8, 40.5], [-6.53, 40.6]], note: "Following Masséna to the frontier. The whole army should be up on the Côa on the 28th.", scale: "both", echelon: "army", branch: "infantry", tacticalUnitIds: [], certainty: "certain" },
    { id: "f-reynier", name: "Reynier's corps", side: "french", commander: "General Reynier", strengthText: "about 9,500", lon: -7.07, lat: 40.33, stance: "holding",
      heading: [], note: "The rearguard, holding Sabugal while the rest get away. It is the corps in front of Charles.", scale: "both", echelon: "army", branch: "infantry", tacticalUnitIds: ["reynier"], certainty: "probable", asOfText: "Reported 3 hours ago by scouts on the ridge" },
    { id: "f-massena", name: "Masséna's main body", side: "french", commander: "Marshal Masséna", strengthText: "perhaps 30,000", lon: -6.78, lat: 40.5, stance: "retreating",
      heading: [[-6.53, 40.6], [-6.1, 40.8], [-5.66, 40.97]], note: "Ney's and Junot's corps, hungry and short of horses, falling back on their magazines. Where each corps stands today is not known.", scale: "both", echelon: "army", branch: "infantry", tacticalUnitIds: ["ney", "junot"], certainty: "guess", asOfText: "Junot by a report 18 hours old; Ney not seen for two days" },
    { id: "f-mina", name: "The guerrillas of Navarre", side: "allied", commander: "Espoz y Mina", strengthText: "some 3,000", lon: -1.75, lat: 42.55, stance: "raiding",
      heading: [[-2.3, 42.6], [-2.75, 42.9]], note: "They fall on the convoys on the great road from France and vanish into the hills.", scale: "both", echelon: "irregulars", branch: "infantry", tacticalUnitIds: [], certainty: "probable" },
    { id: "f-bessieres", name: "Army of the North", side: "french", commander: "Marshal Bessières", strengthText: "about 12,000 to spare", lon: -4.72, lat: 41.65, stance: "advancing",
      heading: [[-5.1, 41.4], [-5.45, 41.12]], note: "Asked to bring cavalry, guns and food to Masséna. He is slow to come.", scale: "both", echelon: "army", branch: "infantry", tacticalUnitIds: [], certainty: "probable" },
    { id: "f-beresford", name: "Beresford's corps", side: "allied", commander: "Marshal Beresford", strengthText: "about 20,000", lon: -7.75, lat: 39.15, stance: "advancing",
      heading: [[-7.3, 39.0], [-6.97, 38.88]], note: "Sent south to drive the French from Campo Maior and lay siege to Badajoz.", scale: "both", echelon: "corps", branch: "infantry", tacticalUnitIds: [], certainty: "certain" },
    { id: "f-mortier", name: "Mortier's corps", side: "french", commander: "Marshal Mortier", strengthText: "about 11,000", lon: -6.8, lat: 38.82, stance: "garrison",
      heading: [], note: "Holds Badajoz and the country round it.", scale: "both", echelon: "corps", branch: "infantry", tacticalUnitIds: [], certainty: "probable" },
    { id: "f-soult", name: "Army of the South", side: "french", commander: "Marshal Soult", strengthText: "about 25,000 across Andalusia", lon: -5.8, lat: 37.55, stance: "holding",
      heading: [], note: "Back in Seville after taking Badajoz. He must watch Cádiz, Granada and Estremadura at once.", scale: "both", echelon: "army", branch: "infantry", tacticalUnitIds: [], certainty: "probable" },
    { id: "f-victor", name: "Victor's corps", side: "french", commander: "Marshal Victor", strengthText: "about 19,000", lon: -6.05, lat: 36.62, stance: "besieging",
      heading: [], note: "Before Cádiz for more than a year. Beaten at Barrosa on 5 March, but the lines still stand.", scale: "both", echelon: "corps", branch: "infantry", tacticalUnitIds: [], certainty: "certain" },
    { id: "f-cadiz", name: "Garrison of Cádiz", side: "allied", commander: "General Graham and the Spanish", strengthText: "about 26,000", lon: -6.29, lat: 36.5, stance: "besieged",
      heading: [], note: "Safe behind the water so long as the navy holds the bay.", scale: "both", echelon: "garrison", branch: "infantry", tacticalUnitIds: [], certainty: "certain" },
    { id: "f-suchet", name: "Army of Aragon", side: "french", commander: "General Suchet", strengthText: "about 20,000", lon: -0.3, lat: 41.45, stance: "advancing",
      heading: [[0.45, 41.25], [1.25, 41.12]], note: "Tortosa fell in January. Tarragona is next.", scale: "both", echelon: "army", branch: "infantry", tacticalUnitIds: [], certainty: "probable" },
  ],
  focus: { lon: -7.09, lat: 40.33, label: "The Côa above Sabugal" },
};

/* ---- Europe, very roughly ---- */
const EUROPE: LL[][] = [
  [
    [-5.6, 36.0], [-6.3, 36.6], [-7.4, 37.2], [-9.0, 37.0], [-8.8, 38.4], [-9.5, 38.8], [-8.7, 41.2], [-9.3, 43.0], [-8.0, 43.7], [-5.7, 43.6], [-1.8, 43.4],
    [-1.2, 44.7], [-1.1, 45.7], [-2.2, 47.2], [-4.6, 48.4], [-3.0, 48.8], [-1.6, 48.65], [-1.6, 49.7], [0.1, 49.5], [1.6, 50.9], [3.6, 51.4], [4.3, 52.2], [4.8, 53.0],
    [6.9, 53.5], [8.6, 53.9], [8.6, 55.5], [8.1, 56.9], [10.5, 57.7], [10.3, 56.2], [9.6, 55.3], [10.0, 54.6], [11.0, 54.1], [12.5, 54.4], [14.2, 53.9], [16.5, 54.5],
    [18.6, 54.7], [19.9, 54.4], [21.1, 55.3], [21.0, 56.8], [21.6, 57.6], [24.0, 57.1], [24.4, 58.3], [23.5, 59.2], [28.0, 59.5], [30.2, 59.9], [28.5, 60.5],
    [25.0, 60.2], [22.9, 59.9], [21.4, 60.8], [21.3, 62.5], [21.5, 64.5], [46, 64.5], [46, 42.5], [41.6, 41.6], [39.7, 43.6], [37.4, 45.3], [35.4, 45.0],
    [33.6, 44.4], [32.5, 45.4], [33.6, 46.1], [30.7, 46.5], [29.7, 45.2], [28.6, 43.8], [27.9, 43.2], [27.5, 42.5], [28.0, 41.9], [29.0, 41.2], [27.5, 40.97],
    [26.2, 40.6], [24.4, 40.9], [23.9, 40.3], [22.9, 40.6], [22.6, 39.3], [24.0, 37.7], [23.0, 37.9], [23.2, 36.5], [22.4, 36.5], [21.7, 36.8], [21.1, 37.9],
    [21.7, 38.3], [20.7, 38.8], [19.4, 40.4], [19.4, 41.8], [18.1, 42.6], [16.4, 43.5], [15.2, 44.2], [14.5, 45.3], [13.6, 44.9], [13.7, 45.7], [12.3, 45.4],
    [12.3, 44.2], [13.6, 43.5], [14.2, 42.4], [16.0, 41.9], [18.5, 40.1], [17.0, 40.5], [16.6, 39.6], [17.1, 38.9], [15.7, 38.0], [16.0, 39.0], [15.6, 40.0],
    [14.3, 40.8], [13.0, 41.25], [12.2, 41.75], [11.1, 42.4], [10.3, 43.5], [9.8, 44.1], [8.9, 44.4], [7.5, 43.75], [6.2, 43.1], [5.0, 43.35], [4.0, 43.5],
    [3.1, 43.1], [3.2, 42.0], [2.2, 41.35], [0.85, 40.7], [-0.3, 39.45], [0.2, 38.75], [-0.7, 37.6], [-2.2, 36.72], [-4.4, 36.7], [-5.6, 36.0],
  ],
  [[26.2, 40.0], [27.0, 40.45], [29.1, 41.1], [31.4, 41.3], [35.0, 42.0], [38.0, 41.0], [41.6, 41.6], [46, 41], [46, 36], [36.0, 36.6], [34.5, 36.8], [32.5, 36.1], [30.6, 36.8], [29.0, 36.3], [27.4, 37.0], [26.3, 38.3], [26.8, 39.4], [26.2, 40.0]],
  [[-13, 35.0], [-5.9, 35.8], [-5.3, 35.9], [-2.9, 35.3], [-1.0, 35.7], [3.0, 36.8], [8.0, 36.9], [10.3, 37.2], [11.0, 36.9], [10.5, 35.5], [10.0, 34.0], [10, 32], [-13, 32], [-13, 35.0]],
  [[-5.7, 50.05], [-3.5, 50.3], [-1.9, 50.6], [1.3, 51.1], [1.6, 52.7], [0.3, 53.0], [-0.1, 53.7], [-1.6, 55.0], [-2.0, 55.8], [-3.3, 56.0], [-2.0, 57.5], [-3.3, 58.6], [-5.0, 58.6], [-5.8, 57.3], [-5.5, 56.0], [-4.8, 55.0], [-3.4, 54.9], [-3.0, 53.8], [-4.5, 53.3], [-4.2, 52.4], [-5.1, 51.8], [-3.2, 51.4], [-3.0, 51.2], [-4.3, 51.1], [-5.7, 50.05]],
  [[-10.0, 51.6], [-8.2, 51.7], [-6.3, 52.2], [-6.0, 53.4], [-5.6, 54.5], [-6.3, 55.2], [-8.3, 55.2], [-8.6, 54.3], [-10.0, 54.2], [-9.5, 53.2], [-10.2, 52.2], [-10.0, 51.6]],
  [[12.9, 55.5], [14.3, 55.5], [16.0, 56.2], [16.6, 57.5], [18.0, 59.0], [18.9, 60.0], [17.2, 61.0], [17.9, 62.6], [20.5, 63.6], [20.5, 64.5], [9.5, 64.5], [9.0, 63.5], [6.0, 62.4], [5.0, 61.0], [5.3, 59.0], [7.0, 58.0], [9.5, 58.9], [10.6, 59.6], [11.1, 59.0], [11.9, 57.6], [12.6, 56.3], [12.9, 55.5]],
  [[12.5, 38.0], [15.6, 38.25], [15.1, 36.7], [12.5, 37.6], [12.5, 38.0]],
  [[8.2, 40.9], [9.7, 41.2], [9.6, 39.1], [8.5, 39.0], [8.2, 40.9]],
  [[8.6, 42.5], [9.5, 43.0], [9.5, 41.4], [8.7, 41.6], [8.6, 42.5]],
  [[11.2, 55.7], [12.6, 56.0], [12.3, 55.0], [11.2, 55.2], [11.2, 55.7]],
];

/** A few lands, very roughly, so the mock shows the shading. */
const LANDS: NonNullable<Strategic["europe"]>["lands"] = [
  { name: "France", powerId: "pw-france", rings: [[[-1.8, 43.4], [-1.2, 44.7], [-1.1, 45.7], [-2.2, 47.2], [-4.6, 48.4], [-1.6, 48.65], [0.1, 49.5], [1.6, 50.9], [4.3, 52.2], [6.9, 53.5], [8.2, 49.0], [7.5, 47.6], [6.2, 46.3], [7.5, 43.75], [5.0, 43.35], [3.1, 43.1], [3.2, 42.4], [-1.8, 43.4]]] },
  { name: "Spain", powerId: "pw-spain", rings: [[[-5.6, 36.0], [-7.4, 37.2], [-7.0, 38.2], [-7.0, 39.7], [-6.2, 41.6], [-8.7, 41.9], [-9.3, 43.0], [-8.0, 43.7], [-1.8, 43.4], [3.2, 42.4], [2.2, 41.35], [-0.3, 39.45], [-0.7, 37.6], [-2.2, 36.72], [-5.6, 36.0]]] },
  { name: "Portugal", powerId: "pw-portugal", rings: [[[-7.4, 37.2], [-9.0, 37.0], [-8.8, 38.4], [-9.5, 38.8], [-8.7, 41.9], [-6.2, 41.6], [-7.0, 39.7], [-7.0, 38.2], [-7.4, 37.2]]] },
  { name: "Great Britain", powerId: "pw-britain", rings: [EUROPE[3]!] },
  { name: "Ireland", powerId: "pw-britain", rings: [EUROPE[4]!] },
  { name: "Sicily", powerId: "pw-sicily", rings: [EUROPE[6]!] },
  { name: "Germany", powerId: "pw-rhine", rings: [[[6.9, 53.5], [8.6, 53.9], [11.0, 54.1], [12.0, 50.3], [13.0, 48.5], [10.0, 47.5], [7.5, 47.6], [8.2, 49.0], [6.9, 53.5]]] },
  { name: "Austria", powerId: "pw-austria", rings: [[[13.0, 48.5], [12.0, 50.3], [18.5, 49.8], [22.5, 48.5], [21.0, 46.0], [16.0, 46.5], [10.0, 47.5], [13.0, 48.5]]] },
];

export const mockStrategic: Strategic = {
  asOf: "1811-03-27T15:00",
  headline: "Masséna is going out of Portugal. Everywhere else the Emperor still holds what he has taken.",
  summary:
    "The third French invasion of Portugal has failed. Masséna sat five months before the Lines of Torres Vedras, starved, and has been in retreat since the first days of March. Wellington follows him to the frontier.\n\n" +
    "In the south it has gone the other way. **Badajoz surrendered to Soult on 11 March**, so the southern gate into Portugal is in French hands, and Beresford has been sent with a third of the army to win it back. Cádiz is still besieged, though Graham beat Victor at Barrosa.\n\n" +
    "Beyond Spain the Empire is at its height and at peace on the Continent. The Emperor has an heir. The one cloud is in the east: the Tsar has opened his ports to neutral ships, and the two emperors no longer trust each other.",
  fronts: [
    { id: "fr-coa", name: "The Portuguese frontier", situation: "Masséna falls back on Ciudad Rodrigo and Salamanca with Wellington close behind. Reynier's rearguard still holds Sabugal on the Côa.", tide: "allied" },
    { id: "fr-estremadura", name: "Estremadura", situation: "Badajoz is French. Beresford marches to retake Campo Maior and besiege it, with few engineers and no proper siege train.", tide: "french" },
    { id: "fr-andalusia", name: "Andalusia and Cádiz", situation: "Victor's lines before Cádiz stand in spite of Barrosa. Soult holds the province but cannot spare men from it for long.", tide: "even" },
    { id: "fr-east", name: "Aragon and Catalonia", situation: "Suchet has Tortosa and is preparing against Tarragona. The Spanish armies of the east are weak.", tide: "french" },
    { id: "fr-guerrilla", name: "The roads of Spain", situation: "No French courier rides without an escort of hundreds. The guerrillas hold down more French soldiers than any army does.", tide: "allied" },
    { id: "fr-sea", name: "The sea", situation: "The Royal Navy is unchallenged. It feeds Lisbon and Cádiz and keeps every French coast under blockade.", tide: "allied" },
    { id: "fr-north", name: "The rest of the Continent", situation: "No war north of the Pyrenees since Wagram. The Danube is the only other front, between the Russians and the Turks.", tide: "quiet" },
  ],
  politics: [
    { id: "p-london", place: "London", title: "A Regent, and the same ministers", text: "The King is mad again and the Prince of Wales has been Regent since February. Against expectation he has kept Mr Perceval's ministry, which means the army in Portugal keeps its money, though the Opposition calls the war hopeless." },
    { id: "p-paris", place: "Paris", title: "An heir to the Empire", text: "The Empress was delivered of a son on 20 March, styled the King of Rome. The Emperor has not come back to Spain and directs his marshals by letter, weeks out of date." },
    { id: "p-lisbon", place: "Lisbon", title: "The Regency and the price of the war", text: "The country north of the Tagus was stripped bare to starve Masséna, and the people who were driven into the Lines are going home to nothing. The Regency Council quarrels with Wellington over money and bread." },
    { id: "p-cadiz", place: "Cádiz", title: "The Cortes", text: "The Cortes sits within sound of the French guns and is writing a constitution. It has declared the nation sovereign. The generals and the liberals distrust each other, and both distrust the English." },
    { id: "p-madrid", place: "Madrid", title: "King Joseph", text: "Joseph Bonaparte reigns in Madrid and rules little beyond it. The marshals take their orders from Paris and keep the revenues of their own provinces." },
    { id: "p-petersburg", place: "St Petersburg", title: "The Tsar loosens the blockade", text: "Since the new year Russian ports are open to neutral ships and French goods are taxed. Both emperors are moving troops towards Poland and both say they want peace." },
    { id: "p-vienna", place: "Vienna", title: "An ally by marriage", text: "Austria is bankrupt and bound to France by the Emperor's marriage. Metternich waits." },
    { id: "p-washington", place: "Washington", title: "The Americans and the trade", text: "The United States have closed their trade with Britain again over the Orders in Council. Their grain still feeds the army in Portugal, under licence." },
  ],
  powers: [
    { id: "pw-france", name: "French Empire", lon: 2.4, lat: 47.2, stance: "french_empire", note: "From Hamburg to Rome, with Holland and the Hanse towns annexed last year." },
    { id: "pw-britain", name: "Great Britain", lon: -1.6, lat: 52.8, stance: "at_war_with_france", note: "At war without a break since 1803. Mistress of the sea." },
    { id: "pw-portugal", name: "Portugal", lon: -8.3, lat: 39.6, stance: "at_war_with_france", note: "The court is in Brazil. The army is British-trained and in the field with Wellington." },
    { id: "pw-spain", name: "Spain", lon: -3.8, lat: 40.0, stance: "in_revolt", note: "Occupied in the main, with a French king, and in arms against him everywhere." },
    { id: "pw-italy", name: "Kingdom of Italy", lon: 11.0, lat: 45.2, stance: "french_empire", note: "The Emperor is its king." },
    { id: "pw-naples", name: "Naples", lon: 15.6, lat: 40.9, stance: "french_ally", note: "King Joachim Murat." },
    { id: "pw-sicily", name: "Sicily", lon: 14.0, lat: 37.5, stance: "at_war_with_france", note: "The Bourbon court, kept by a British garrison and fleet." },
    { id: "pw-rhine", name: "Confederation of the Rhine", lon: 10.0, lat: 50.3, stance: "french_ally", note: "The German princes, who find the Emperor his soldiers." },
    { id: "pw-prussia", name: "Prussia", lon: 14.5, lat: 52.6, stance: "occupied", note: "Half its old size, with French garrisons in its fortresses." },
    { id: "pw-austria", name: "Austria", lon: 16.3, lat: 47.6, stance: "french_ally", note: "Beaten in 1809. The Emperor's father-in-law." },
    { id: "pw-warsaw", name: "Duchy of Warsaw", lon: 20.8, lat: 52.0, stance: "french_ally", note: "The Emperor's Polish outpost, and the Tsar's grievance." },
    { id: "pw-russia", name: "Russia", lon: 31.0, lat: 56.5, stance: "french_ally", note: "An ally since Tilsit, in name. Cooling fast." },
    { id: "pw-denmark", name: "Denmark and Norway", lon: 9.4, lat: 56.0, stance: "french_ally", note: "Since the British took its fleet in 1807." },
    { id: "pw-sweden", name: "Sweden", lon: 15.5, lat: 60.0, stance: "neutral", note: "At war with Britain on paper. A French marshal is now its crown prince." },
    { id: "pw-turkey", name: "Ottoman Empire", lon: 29.5, lat: 39.5, stance: "neutral", note: "At war with Russia on the Danube since 1806." },
  ],
  europe: { bounds: { west: -11.5, south: 34.5, east: 40, north: 62.5 }, coast: EUROPE, lands: LANDS },
  divergences: [
    { id: "d-charles", when: "1808", sortDate: "1808-08-01T00:00", topic: "Charles himself", otl: "No such officer served on Wellington's staff.", ittl: "Charles lands with the army in Portugal and serves through every campaign since.", consequence: "Everything below follows from what he does.", basis: "settled" },
    { id: "d-bussaco", when: "27 September 1810", sortDate: "1810-09-27T06:00", topic: "Bussaco", otl: "Wellington beat off Masséna's attack on the ridge, then fell back when the French found a road round his left.", ittl: "The same battle and the same retreat. Charles carried Craufurd's message along the ridge under fire.", consequence: "He is taken on to the staff.", basis: "played" },
    { id: "d-coimbra", when: "7 October 1810", sortDate: "1810-10-07T00:00", topic: "Coimbra retaken", otl: "Trant's militia retook Coimbra behind Masséna and captured some 4,500 French sick and wounded.", ittl: "The same, and a bag of Masséna's returns was taken with them.", consequence: "Headquarters knows the French strength more closely than it did.", basis: "estimate" },
    { id: "d-lines", when: "October 1810 to March 1811", sortDate: "1810-10-14T00:00", topic: "Before the Lines", otl: "Masséna halted before the Lines of Torres Vedras, fell back to Santarém in November and stayed there, starving, until 5 March.", ittl: "He stays as long, but begins his retreat on 2 March, three days sooner.", consequence: "The pursuit runs three days ahead of the real one.", basis: "settled" },
    { id: "d-regency", when: "5 February 1811", sortDate: "1811-02-05T00:00", topic: "The Regency", otl: "The Prince of Wales became Regent and, against expectation, kept Perceval's ministry.", ittl: "The same.", consequence: "Recorded so that it is not forgotten: London is unchanged.", basis: "settled" },
    { id: "d-barrosa", when: "5 March 1811", sortDate: "1811-03-05T00:00", topic: "Barrosa", otl: "Graham beat Victor on the hill of Barrosa, but the siege of Cádiz was not raised.", ittl: "The same.", basis: "settled" },
    { id: "d-mondego", when: "10 to 13 March 1811", sortDate: "1811-03-10T00:00", topic: "The fords of the Mondego", otl: "Masséna tried for Coimbra and the country north of the Mondego. Trant held the broken bridge, and after the fight at Redinha the French gave it up and turned east.", ittl: "Charles held the fords above the town for three days with two squadrons. Masséna turned east a day sooner.", consequence: "Wellington gives him Taylor's brigade.", basis: "played" },
    { id: "d-badajoz", when: "11 March 1811", sortDate: "1811-03-11T00:00", topic: "Badajoz", otl: "The fortress surrendered to Soult after its governor Menacho was killed.", ittl: "The same.", consequence: "Wellington must send Beresford south and cannot linger on the Côa.", basis: "settled" },
    { id: "d-alfaiates", when: "18 to 21 March 1811", sortDate: "1811-03-18T06:00", topic: "The Alfaiates road", otl: "French couriers to and from Spain were harried by Sánchez's lancers, but the road was never shut.", ittl: "Charles and Sánchez shut it for four days and took two bags of letters.", consequence: "Masséna's orders reach his corps late or not at all.", basis: "played" },
    { id: "d-ney", when: "22 March 1811", sortDate: "1811-03-22T00:00", topic: "Ney", otl: "Ney refused Masséna's order to march south towards Coria and was sent away from the army.", ittl: "The quarrel happens, but Ney is still with his corps.", consequence: "Nobody on the British side knows where his corps is, or whose orders it obeys.", basis: "settled" },
    { id: "d-brigade", when: "22 to 27 March 1811", sortDate: "1811-03-22T18:00", topic: "A brigade east of the Côa", otl: "No British force stood east of the Côa while Masséna was still on it.", ittl: "Taylor's brigade has been hidden in an oak wood on the east bank since the 22nd.", consequence: "A French patrol found the wood on the afternoon of the 27th.", basis: "played" },
    { id: "d-strength", when: "End of March 1811", sortDate: "1811-03-27T00:00", topic: "The strength of the armies", otl: "Wellington had about 38,000 men on the frontier, Masséna about 44,000 fit to march.", ittl: "Wellington about 38,000. Masséna perhaps 40,000, having lost more stragglers on the faster retreat.", basis: "estimate" },
  ],
  watch: [
    "Whether Reynier stays at Sabugal for another day.",
    "Where Ney's corps is, and whether Junot moves to support Reynier.",
    "Whether Bessières brings Masséna the horses and food he has asked for.",
    "How soon Beresford can sit down before Badajoz, and with what guns.",
    "Any sign that Soult will march north out of Andalusia.",
    "The Tsar and the Emperor: every month of quiet in the east is a month the Emperor can send men to Spain.",
  ],
};

/** Sample fog for the tactical sheet at the opening. */
export const mockSight: PlayerView["sight"] = [
  { x: 61, y: 54, radius: 11, kind: "eyes", ageHours: 0, source: "own eyes" },
  { x: 75, y: 45, radius: 6, kind: "own", ageHours: 3, source: "the scouts on the ridge" },
  { x: 52, y: 35, radius: 8, kind: "report", ageHours: 3, source: "scouts on the ridge" },
  { x: 51.5, y: 71, radius: 5.5, kind: "own", ageHours: 2, source: "a runner from the ford" },
  { x: 72, y: 86, radius: 5.5, kind: "own", ageHours: 6, source: "Sánchez's letter" },
  { x: 29, y: 50, radius: 6, kind: "report", ageHours: 19, source: "Lord Wellington, in person" },
  { x: 86, y: 66, radius: 6, kind: "report", ageHours: 18, source: "a scout who watched their fires" },
];
