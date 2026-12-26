/**
 * Builds the real geography for the operational and strategic sheets. Run by hand, never at app start:
 *
 *   npx tsx packages/content/scripts/build-theatre.ts
 *
 * It writes generated TypeScript into packages/content/src/theatre/ (geo.generated.ts and
 * relief.generated.ts), which is committed. Nothing here is campaign content: only coast, rivers,
 * frontiers and the height of the ground.
 *
 * Sources
 * - Natural Earth (public domain, naturalearthdata.com), from the nvkelso/natural-earth-vector repository:
 *   10m coastline, 10m rivers and the 10m Europe rivers supplement, 10m land boundary lines for the theatre;
 *   50m coastline for the small map of Europe.
 * - Copernicus DEM GLO-90 (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided
 *   under COPERNICUS by the European Union and ESA; all rights reserved), from the AWS open data bucket.
 *   Only the 300 by 300 overview of each one-degree tile is read, by byte range.
 *
 * Two rivers the campaign turns on, the Côa and the Águeda, are in none of the Natural Earth sets. They
 * are traced here over the DEM from a village near the source to the mouth, the way water would run, and
 * checked against the towns that stand on them. Their lines are real ground, but they are a tracing and
 * not a surveyed centre line.
 *
 * Requests are sequential and go through `curl`, so the script works behind a proxy. Downloads are kept
 * in a cache directory (THEATRE_CACHE, default: the system temp directory) and reused on the next run.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as geotiff from "geotiff";

type Pt = [number, number];
interface Bounds { west: number; south: number; east: number; north: number }

/** The theatre: Portugal, and Spain as far east as Valencia and the western Pyrenees. */
export const THEATRE_BOUNDS: Bounds = { west: -10, south: 35.8, east: 0.5, north: 44 };
/** The small map of Europe on the strategic sheet. */
export const EUROPE_BOUNDS: Bounds = { west: -12, south: 34, east: 45, north: 62 };
/** The enlarged window on the operational sheet: the frontier from Guarda to Ciudad Rodrigo. */
export const INSET_BOUNDS: Bounds = { west: -7.45, south: 40.2, east: -6.45, north: 40.8 };
const GRID = { cols: 160, rows: 160 };
const INSET_GRID = { cols: 150, rows: 118 };

const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";
const DEM = "https://copernicus-dem-90m.s3.amazonaws.com/";
const CACHE = process.env.THEATRE_CACHE ?? join(tmpdir(), "desk-theatre-cache");
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "theatre");

/* ───────────── fetching ───────────── */

function curl(args: string[]): Buffer {
  return execFileSync("curl", ["-sS", "--fail", "--retry", "2", "-A", "theatre-build-script", ...args], { maxBuffer: 1 << 29 });
}

function naturalEarth(name: string): any {
  const file = join(CACHE, `${name}.geojson`);
  if (!existsSync(file)) {
    console.log(`fetching ${name}`);
    writeFileSync(file, curl([`${NE}${name}.geojson`]));
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

function lines(feature: any): Pt[][] {
  const g = feature.geometry;
  if (!g) return [];
  if (g.type === "LineString") return [g.coordinates];
  if (g.type === "MultiLineString") return g.coordinates;
  return [];
}

/* ───────────── line work ───────────── */

const inside = (b: Bounds, [x, y]: Pt) => x >= b.west && x <= b.east && y >= b.south && y <= b.north;

/** Where the segment from an inside point to an outside point leaves the box. */
function exitPoint(b: Bounds, a: Pt, o: Pt): Pt {
  let t = 1;
  const [ax, ay] = a, [ox, oy] = o;
  if (ox < b.west) t = Math.min(t, (b.west - ax) / (ox - ax));
  if (ox > b.east) t = Math.min(t, (b.east - ax) / (ox - ax));
  if (oy < b.south) t = Math.min(t, (b.south - ay) / (oy - ay));
  if (oy > b.north) t = Math.min(t, (b.north - ay) / (oy - ay));
  return [ax + (ox - ax) * t, ay + (oy - ay) * t];
}

/** Cuts a line to the box. A line that leaves and comes back becomes several pieces. */
function clip(b: Bounds, line: Pt[]): Pt[][] {
  const out: Pt[][] = [];
  let run: Pt[] = [];
  for (let i = 0; i < line.length; i++) {
    const p = line[i]!;
    const prev = line[i - 1];
    if (inside(b, p)) {
      if (run.length === 0 && prev && !inside(b, prev)) run.push(exitPoint(b, p, prev));
      run.push(p);
    } else if (run.length > 0) {
      run.push(exitPoint(b, run[run.length - 1]!, p));
      out.push(run);
      run = [];
    }
  }
  if (run.length > 1) out.push(run);
  return out.filter((r) => r.length > 1);
}

/** Douglas and Peucker, in degrees. */
function simplify(line: Pt[], tol: number): Pt[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = line[a]!, [bx, by] = line[b]!;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let worst = -1, far = 0;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = line[i]!;
      const d = len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
      if (d > far) { far = d; worst = i; }
    }
    if (worst >= 0 && far > tol) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  return line.filter((_, i) => keep[i]);
}

const round = (line: Pt[]): Pt[] => {
  const out: Pt[] = [];
  for (const [x, y] of line) {
    const p: Pt = [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
};

const extent = (line: Pt[]) => {
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  for (const [x, y] of line) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return Math.max(e - w, n - s);
};

/** Joins pieces that meet end to end, so that a river is one line where the data allows. */
function join_(pieces: Pt[][]): Pt[][] {
  const left = pieces.map((p) => p.slice());
  const close = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < left.length; i++) {
      for (let j = 0; j < left.length; j++) {
        if (i === j) continue;
        const a = left[i]!, b = left[j]!;
        let joined: Pt[] | undefined;
        if (close(a[a.length - 1]!, b[0]!)) joined = [...a, ...b.slice(1)];
        else if (close(a[a.length - 1]!, b[b.length - 1]!)) joined = [...a, ...b.slice(0, -1).reverse()];
        else if (close(a[0]!, b[0]!)) joined = [...a.slice().reverse(), ...b.slice(1)];
        if (joined) {
          left[i] = joined;
          left.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return left;
}

function coastline(file: string, b: Bounds, tol: number, minExtent: number): Pt[][] {
  const out: Pt[][] = [];
  for (const f of naturalEarth(file).features) {
    for (const l of lines(f)) {
      for (const piece of clip(b, l)) {
        if (extent(piece) < minExtent) continue; // islets and rocks
        const s = round(simplify(piece, tol));
        if (s.length > 1) out.push(s);
      }
    }
  }
  return out;
}

/* ───────────── the lands of Europe, for shading by power ───────────── */

/** Modern countries stand in for the states of 1811. Each goes to the power that held it. */
const LAND_POWER: Record<string, string> = {
  France: "france", Belgium: "france", Netherlands: "france", Luxembourg: "france", Switzerland: "france", Italy: "france", Slovenia: "france", Croatia: "france",
  "United Kingdom": "britain", Ireland: "britain", Portugal: "portugal", Spain: "spain-joseph",
  Russia: "russia", Finland: "russia", Estonia: "russia", Latvia: "russia", Lithuania: "russia", Belarus: "russia", Ukraine: "russia", Moldova: "russia", Georgia: "russia",
  Austria: "austria", Hungary: "austria", Czechia: "austria", "Czech Republic": "austria", Slovakia: "austria",
  Germany: "rhine", Poland: "warsaw", Denmark: "denmark", Norway: "denmark", Sweden: "sweden",
  Turkey: "ottoman", Greece: "ottoman", Bulgaria: "ottoman", Romania: "ottoman", Serbia: "ottoman", "Republic of Serbia": "ottoman", "Bosnia and Herzegovina": "ottoman",
  Albania: "ottoman", "North Macedonia": "ottoman", Macedonia: "ottoman", Montenegro: "ottoman", Kosovo: "ottoman", Cyprus: "ottoman", "Northern Cyprus": "ottoman",
};

/** Keep the part of a closed ring on one side of a straight line (Sutherland and Hodgman). */
function halfPlane(ring: Pt[], keep: (p: Pt) => boolean, cross: (a: Pt, b: Pt) => Pt): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    if (keep(a)) out.push(a);
    if (keep(a) !== keep(b)) out.push(cross(a, b));
  }
  return out;
}
const atLon = (x: number) => (a: Pt, b: Pt): Pt => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
const atLat = (y: number) => (a: Pt, b: Pt): Pt => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
const middle = (ring: Pt[]): Pt => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];

const CLIO = "https://raw.githubusercontent.com/Seshat-Global-History-Databank/cliopatria/main/cliopatria.geojson.zip";

/** The polities of 1811 that touch the Europe sheet, from the Cliopatria dataset (CC BY 4.0). Kept in the cache once cut out. */
function cliopatria1811(): any {
  const file = join(CACHE, "cliopatria-1811-europe.json");
  if (!existsSync(file)) {
    const zip = join(CACHE, "cliopatria.geojson.zip");
    if (!existsSync(zip)) {
      console.log("fetching cliopatria (47 MB)");
      execFileSync("curl", ["-sS", "--fail", "--retry", "2", "-L", "-A", "theatre-build-script", "-o", zip, CLIO]);
    }
    const all = JSON.parse(execFileSync("unzip", ["-p", zip], { maxBuffer: 1 << 29 }).toString("utf8"));
    const b = EUROPE_BOUNDS;
    const features = all.features.filter((f: any) => {
      const p = f.properties;
      if (!f.geometry || p.FromYear > 1811 || p.ToYear < 1811) return false;
      const polys: Pt[][][] = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      const pts = polys.flatMap((poly) => poly[0] as Pt[]);
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      return xs.some((x) => x > b.west) && xs.some((x) => x < b.east) && ys.some((y) => y > b.south) && ys.some((y) => y < b.north);
    });
    writeFileSync(file, JSON.stringify({ type: "FeatureCollection", features }));
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Which power on the strategic sheet each state of 1811 stands with. A state not listed is drawn as plain land. */
const RHINE = ["Kingdom of Bavaria", "Kingdom of Württemberg", "Kingdom of Saxony", "Kingdom of Westphalia", "Grand Duchy of Baden", "Grand Duchy of Berg", "Grand Duchy of Hesse", "Grand Duchy of Würzburg", "Duchy of Nassau", "Duchy of Mecklenburg", "Duchy of Anhalt", "Saxe-Altenburg", "Grand Duchy of Saxe-Weimar-Eisenach", "Principality of Reuss-Gera", "Principality of Lippe", "Principality of Waldeck and Pyrmont", "Principality of Hohenzollern-Sigmaringen", "Principality of Regensberg", "Principality of Liechtenstein"];
const STATE_POWER: Record<string, string> = {
  "First French Empire": "france", "Kingdom of Italy (Napoleonic)": "france", "Kingdom of Naples (Napoleonic)": "france", "Helvetic Republic": "france",
  "Grand Duchy of Tuscany": "france", "Free City of Lübeck": "france", "Free City of Danzig": "france",
  ...Object.fromEntries(RHINE.map((n) => [n, "rhine"])),
  "United Kingdom": "britain", "British Empire": "britain", "British Colonial Empire": "britain",
  "Kingdom of Portugal": "portugal", "Kingdom of Spain": "spain-cadiz",
  "Russian Empire": "russia", "Austrian Empire": "austria", "Kingdom of Prussia": "prussia", "Duchy of Warsaw": "warsaw",
  "Denmark-Norway": "denmark", "Kingdom of Sweden": "sweden", "Ottoman Empire": "ottoman",
};

function lands(b: Bounds, tol: number, minExtent: number): { name: string; powerId?: string; rings: Pt[][] }[] {
  const groups = new Map<string, { name: string; powerId?: string; rings: Pt[][] }>();
  const put = (name: string, powerId: string | undefined, ring: Pt[]) => {
    if (ring.length < 4 || extent(ring) < minExtent) return;
    // Only what shows: at least one corner inside the sheet, or the ring spans it.
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    if (Math.max(...xs) < b.west || Math.min(...xs) > b.east || Math.max(...ys) < b.south || Math.min(...ys) > b.north) return;
    // Cut to a margin round the sheet, so that Russia does not carry Siberia.
    let cut = ring;
    const m = 3;
    cut = halfPlane(cut, (p) => p[0] >= b.west - m, atLon(b.west - m));
    cut = halfPlane(cut, (p) => p[0] <= b.east + m, atLon(b.east + m));
    cut = halfPlane(cut, (p) => p[1] >= b.south - m, atLat(b.south - m));
    cut = halfPlane(cut, (p) => p[1] <= b.north + m, atLat(b.north + m));
    if (cut.length < 4) return;
    const closed = [...cut, cut[0]!];
    const s = round(simplify(closed, tol));
    if (s.length < 4) return;
    const key = `${name}|${powerId ?? ""}`;
    (groups.get(key) ?? groups.set(key, { name, ...(powerId ? { powerId } : {}), rings: [] }).get(key)!).rings.push(s);
  };
  // The states of 1811, from Cliopatria. Names in brackets there are empires summed up, which would double the ground.
  for (const f of cliopatria1811().features) {
    const name: string = f.properties.Name;
    if (name.startsWith("(")) continue;
    const g = f.geometry;
    if (!g) continue;
    const polys: Pt[][][] = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    // Cliopatria has no Prussia between 1809 and 1813; the shape it calls the Confederation of the Rhine in those years is Prussia after Tilsit.
    const shown = name === "Confederation of the Rhine" ? "Kingdom of Prussia" : name;
    for (const poly of polys) {
      let ring = poly[0] as Pt[]; // outer ring only
      if (!ring || ring.length < 4) continue;
      const first = ring[0]!, last = ring[ring.length - 1]!;
      if (first[0] === last[0] && first[1] === last[1]) ring = ring.slice(0, -1);
      if (shown === "First French Empire") {
        // Cliopatria draws the Spain that French armies hold as part of the Empire. South of the Pyrenees it is King Joseph's.
        const spain = (q: Pt) => q[0] < 3.4 && q[1] < 43.35 - ((q[0] + 1.8) * 0.92) / 5;
        const edge = (inSide: (q: Pt) => boolean) => (p1: Pt, p2: Pt): Pt => {
          let lo = inSide(p1) ? p1 : p2, hi = inSide(p1) ? p2 : p1;
          for (let n = 0; n < 30; n++) { const mid: Pt = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]; if (inSide(mid)) lo = mid; else hi = mid; }
          return lo;
        };
        const not = (q: Pt) => !spain(q);
        put("Spain held by the French", "spain-joseph", halfPlane(ring, spain, edge(spain)));
        put(shown, "france", halfPlane(ring, not, edge(not)));
        continue;
      }
      put(shown, STATE_POWER[shown], ring);
    }
  }
  // Cliopatria leaves Sicily empty in 1811: the island itself, from Natural Earth, for the Bourbon court.
  for (const f of naturalEarth("ne_50m_admin_0_countries").features) {
    if ((f.properties.ADMIN ?? f.properties.NAME) !== "Italy") continue;
    for (const poly of f.geometry.coordinates as Pt[][][]) {
      const ring = (poly[0] as Pt[]).slice(0, -1);
      const [mx, my] = middle(ring);
      if (mx > 12 && mx < 16 && my > 36.4 && my < 38.4) put("Kingdom of Sicily", "sicily", ring);
    }
  }
  return [...groups.values()].sort((x, y) => x.name.localeCompare(y.name));
}

/* ───────────── rivers and frontiers ───────────── */

/** Natural Earth's names (Spanish or Portuguese by reach) to the one English name the campaign uses. */
const RIVERS: Record<string, string> = {
  Tajo: "Tagus", Tejo: "Tagus", Duero: "Douro", Douro: "Douro", Ebro: "Ebro", Guadiana: "Guadiana",
  Guadalquivir: "Guadalquivir", "Miño": "Minho", Mio: "Minho", Minho: "Minho", Mondego: "Mondego",
  "Zêzere": "Zêzere", "Alagón": "Alagón", Tormes: "Tormes", Esla: "Esla", Pisuerga: "Pisuerga",
  Alberche: "Alberche", "Tiétar": "Tiétar", Sorraia: "Sorraia", Sado: "Sado", Genil: "Genil", Sil: "Sil",
  "Júcar": "Júcar", Segura: "Segura", Henares: "Henares", "Jalón": "Jalón", Segre: "Segre", Cinca: "Cinca", Adour: "Adour",
};

function rivers(b: Bounds): { name: string; points: Pt[] }[] {
  const byName = new Map<string, Pt[][]>();
  const seen = new Set<string>();
  for (const file of ["ne_10m_rivers_lake_centerlines", "ne_10m_rivers_europe"]) {
    for (const f of naturalEarth(file).features) {
      const raw: string = f.properties.name ?? "";
      let name = RIVERS[raw];
      if (!name) continue;
      // Natural Earth's Europe supplement names the Aragón, in Navarre, "Alagón". The real Alagón is in Estremadura.
      if (name === "Alagón" && (lines(f)[0]?.[0]?.[0] ?? -9) > -3) name = "Aragón";
      for (const l of lines(f)) {
        for (const piece of clip(b, l)) {
          const key = `${name}:${piece[0]![0].toFixed(3)},${piece[0]![1].toFixed(3)}:${piece.length}`;
          if (seen.has(key)) continue; // the same reach in both sets
          seen.add(key);
          byName.set(name, [...(byName.get(name) ?? []), piece]);
        }
      }
    }
  }
  const out: { name: string; points: Pt[] }[] = [];
  for (const [name, pieces] of byName) {
    for (const piece of join_(pieces)) {
      const s = round(simplify(piece, 0.006));
      if (s.length > 1 && extent(s) > 0.05) out.push({ name, points: s });
    }
  }
  return out;
}

function frontiers(b: Bounds): { name: string; points: Pt[] }[] {
  const wanted: [string, string, string][] = [
    ["Portugal", "Spain", "Portugal and Spain"],
    ["Spain", "France", "Spain and France"],
  ];
  const out: { name: string; points: Pt[] }[] = [];
  for (const [a, c, name] of wanted) {
    const pieces: Pt[][] = [];
    for (const f of naturalEarth("ne_10m_admin_0_boundary_lines_land").features) {
      const p = f.properties;
      const pair = [p.ADM0_LEFT ?? p.adm0_left, p.ADM0_RIGHT ?? p.adm0_right];
      if (!(pair.includes(a) && pair.includes(c))) continue;
      for (const l of lines(f)) pieces.push(...clip(b, l));
    }
    for (const piece of join_(pieces)) {
      const s = round(simplify(piece, 0.006));
      if (s.length > 1) out.push({ name, points: s });
    }
  }
  return out;
}

/* ───────────── the ground: Copernicus DEM ───────────── */

interface Tile { size: number; data: Float32Array }

/** One-degree tile named by its south-west corner; undefined where the tile is all sea and does not exist. */
async function demTile(lat: number, lon: number): Promise<Tile | undefined> {
  const ns = lat >= 0 ? "N" : "S", ew = lon >= 0 ? "E" : "W";
  const id = `Copernicus_DSM_COG_30_${ns}${String(Math.abs(lat)).padStart(2, "0")}_00_${ew}${String(Math.abs(lon)).padStart(3, "0")}_00_DEM`;
  const file = join(CACHE, `${id}.f32`);
  const none = join(CACHE, `${id}.none`);
  if (existsSync(none)) return undefined;
  if (existsSync(file)) {
    const buf = readFileSync(file);
    const data = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    return { size: Math.round(Math.sqrt(data.length)), data };
  }
  const url = `${DEM}${id}/${id}.tif`;
  // Byte ranges through curl, in blocks, so that a tile costs three or four small requests.
  const BLOCK = 1 << 16;
  const blocks = new Map<number, Buffer>();
  const block = (i: number): Buffer => {
    let b = blocks.get(i);
    if (!b) {
      b = curl(["-r", `${i * BLOCK}-${(i + 1) * BLOCK - 1}`, url]);
      blocks.set(i, b);
    }
    return b;
  };
  try {
    block(0);
  } catch {
    writeFileSync(none, ""); // 403 or 404: open sea
    return undefined;
  }
  const source = {
    async fetch(slices: { offset: number; length: number }[]) {
      return slices.map(({ offset, length }) => {
        const out = Buffer.alloc(length);
        let done = 0;
        while (done < length) {
          const at = offset + done;
          const b = block(Math.floor(at / BLOCK));
          const from = at % BLOCK;
          if (from >= b.length) break; // past the end of the file
          const n = Math.min(length - done, b.length - from);
          b.copy(out, done, from, from + n);
          done += n;
        }
        return out.buffer.slice(out.byteOffset, out.byteOffset + done);
      });
    },
    get fileSize() { return null; },
    async close() {},
  };
  const tiff = await (geotiff as any).GeoTIFF.fromSource(source);
  const count: number = await tiff.getImageCount();
  const image = await tiff.getImage(count - 1); // the smallest overview
  const size: number = image.getWidth();
  if (image.getHeight() !== size) throw new Error(`${id}: overview is not square`);
  const raster = (await image.readRasters({ interleave: true })) as Float32Array;
  const data = Float32Array.from(raster);
  writeFileSync(file, Buffer.from(data.buffer));
  console.log(`  ${id}: ${size} by ${size}, ${blocks.size} requests`);
  return { size, data };
}

class Ground {
  private tiles = new Map<string, Tile | undefined>();
  async load(b: Bounds) {
    for (let lat = Math.floor(b.south); lat < b.north; lat++) {
      for (let lon = Math.floor(b.west); lon < b.east; lon++) {
        const key = `${lat},${lon}`;
        if (!this.tiles.has(key)) this.tiles.set(key, await demTile(lat, lon));
      }
    }
  }
  /** Height in metres at a point; 0 at sea. Nearest sample of the overview. */
  at(lon: number, lat: number): number {
    const tLat = Math.floor(lat), tLon = Math.floor(lon);
    const t = this.tiles.get(`${tLat},${tLon}`);
    if (!t) return 0;
    const col = Math.min(t.size - 1, Math.floor((lon - tLon) * t.size));
    const row = Math.min(t.size - 1, Math.floor((tLat + 1 - lat) * t.size));
    const h = t.data[row * t.size + col]!;
    return Number.isFinite(h) && h > 0 ? h : 0;
  }
}

/** Mean height of each cell, row by row from the north-west corner. Sea is 0; land is at least 1. */
function heightGrid(g: Ground, b: Bounds, GRID = { cols: 160, rows: 160 }): number[] {
  const out: number[] = [];
  const dx = (b.east - b.west) / GRID.cols, dy = (b.north - b.south) / GRID.rows;
  const N = 6; // samples each way inside a cell
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = 0; c < GRID.cols; c++) {
      let sum = 0, land = 0;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const h = g.at(b.west + (c + (i + 0.5) / N) * dx, b.north - (r + (j + 0.5) / N) * dy);
          sum += h;
          if (h > 0) land++;
        }
      }
      out.push(land * 2 < N * N ? 0 : Math.max(1, Math.round(sum / land)));
    }
  }
  return out;
}

/**
 * A river traced over the DEM from a point near its source to its mouth, the way water finds it: the
 * ground is flooded outwards from the upper point, always taking the lowest cell on the edge of the
 * flood next, so hollows fill and spill at their lowest lip. The way the flood first reached the mouth
 * is the drainage line. Both points are first moved to the lowest ground within about a mile.
 */
function traceRiver(g: Ground, upper: Pt, mouth: Pt): Pt[] {
  const STEP = 1 / 300; // one overview sample
  const snap = ([lon, lat]: Pt): Pt => {
    let best: Pt = [lon, lat], low = Infinity;
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
      const p: Pt = [lon + i * STEP, lat + j * STEP];
      const h = g.at(p[0], p[1]);
      if (h > 0 && h < low) { low = h; best = p; }
    }
    return best;
  };
  const a = snap(upper), z = snap(mouth);
  const pad = 0.3;
  const west = Math.min(a[0], z[0]) - pad, north = Math.max(a[1], z[1]) + pad;
  const cols = Math.ceil((Math.max(a[0], z[0]) + pad - west) / STEP), rows = Math.ceil((north - (Math.min(a[1], z[1]) - pad)) / STEP);
  const idx = (p: Pt) => Math.round((north - p[1]) / STEP) * cols + Math.round((p[0] - west) / STEP);
  const pos = (i: number): Pt => [west + (i % cols) * STEP, north - Math.floor(i / cols) * STEP];
  const from = new Int32Array(cols * rows).fill(-2); // -2 = not reached
  const start = idx(a), goal = idx(z);
  // A binary heap of [height, order, cell]; order keeps ties in the order they were met.
  const heap: [number, number, number][] = [];
  const less = (x: [number, number, number], y: [number, number, number]) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
  const push = (e: [number, number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!less(heap[i]!, heap[p]!)) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; }
  };
  const pop = (): [number, number, number] => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l]!, heap[m]!)) m = l;
        if (r < heap.length && less(heap[r]!, heap[m]!)) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  let order = 0;
  from[start] = -1;
  push([g.at(a[0], a[1]), order++, start]);
  let reached = false;
  while (heap.length) {
    const [, , i] = pop();
    if (i === goal) { reached = true; break; }
    const row = Math.floor(i / cols), col = i % cols;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const r2 = row + dr, c2 = col + dc;
      if (r2 < 0 || c2 < 0 || r2 >= rows || c2 >= cols) continue;
      const j = r2 * cols + c2;
      if (from[j] !== -2) continue;
      from[j] = i;
      const p = pos(j);
      push([g.at(p[0], p[1]), order++, j]);
    }
  }
  if (!reached) throw new Error("river trace did not reach its mouth");
  const out: Pt[] = [];
  for (let i = goal; i !== -1; i = from[i]!) out.push(pos(i));
  out.reverse();
  return round(simplify(out, 0.004));
}

/* ───────────── writing ───────────── */

const ts = (v: unknown) => JSON.stringify(v);

async function main() {
  mkdirSync(CACHE, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const b = THEATRE_BOUNDS;

  const coast = coastline("ne_10m_coastline", b, 0.003, 0.03);
  const europe = coastline("ne_50m_coastline", EUROPE_BOUNDS, 0.03, 0.25);
  const borders = frontiers(b);
  const europeLands = lands(EUROPE_BOUNDS, 0.05, 0.25);
  console.log(`lands ${europeLands.length}, ${europeLands.reduce((a, l) => a + l.rings.reduce((s, r) => s + r.length, 0), 0)} points; without a power: ${europeLands.filter((l) => !l.powerId).map((l) => l.name).join(", ")}`);
  const named = rivers(b);

  console.log("reading the ground");
  const ground = new Ground();
  await ground.load(b);
  const heights = heightGrid(ground, b);
  const insetHeights = heightGrid(ground, INSET_BOUNDS, INSET_GRID);

  // [longitude, latitude] of known points, source first.
  const coa = traceRiver(ground, [-6.885, 40.283], [-7.11, 41.08]); // Fóios to the Douro below Vila Nova de Foz Côa
  const agueda = traceRiver(ground, [-6.817, 40.3], [-6.935, 41.025]); // Navasfrías to the Douro at Barca d'Alva
  // The trace is only kept if it passes the towns that stand on each river.
  const near = (line: Pt[], [x, y]: Pt) => Math.min(...line.map(([a, c]) => Math.hypot(a - x, c - y)));
  for (const [river, town, at] of [[coa, "Sabugal", [-7.09, 40.351]], [coa, "the bridge below Almeida", [-6.94, 40.728]], [agueda, "Ciudad Rodrigo", [-6.535, 40.6]]] as [Pt[], string, Pt][]) {
    const d = near(river, at);
    console.log(`  trace passes ${town} at ${d.toFixed(3)} degrees`);
    if (d > 0.04) throw new Error(`river trace misses ${town}`);
  }
  named.push({ name: "Côa", points: coa }, { name: "Águeda", points: agueda });
  named.sort((x, y) => x.name.localeCompare(y.name));

  const count = (ls: Pt[][]) => ls.reduce((a, l) => a + l.length, 0);
  console.log(`coast ${count(coast)} points in ${coast.length} lines; europe ${count(europe)} in ${europe.length}; borders ${count(borders.map((x) => x.points))}; rivers ${count(named.map((x) => x.points))} in ${named.length}`);
  console.log(`rivers: ${[...new Set(named.map((r) => r.name))].join(", ")}`);

  const head = "// GENERATED by packages/content/scripts/build-theatre.ts. Do not edit by hand: run the script again.\n";
  writeFileSync(
    join(OUT, "geo.generated.ts"),
    `${head}// Coast, rivers and frontiers: Natural Earth (public domain). The Côa and the Águeda: traced from the Copernicus DEM.
type Pt = [number, number];
type Bounds = { west: number; south: number; east: number; north: number };
export const THEATRE_BOUNDS: Bounds = ${ts(b)};
export const EUROPE_BOUNDS: Bounds = ${ts(EUROPE_BOUNDS)};
export const THEATRE_COAST: Pt[][] = ${ts(coast)};
export const THEATRE_BORDERS: { name: string; points: Pt[] }[] = ${ts(borders)};
export const THEATRE_RIVERS: { name: string; points: Pt[] }[] = ${ts(named)};
export const EUROPE_COAST: Pt[][] = ${ts(europe)};
// Modern countries (Natural Earth), standing in for the states of 1811, each given to the power that held it.
export const EUROPE_LANDS: { name: string; powerId?: string; rings: Pt[][] }[] = ${ts(europeLands)};
`,
  );
  writeFileSync(
    join(OUT, "relief.generated.ts"),
    `${head}// Mean height in metres of each cell over THEATRE_BOUNDS, row by row from the north-west corner. Sea is 0.
export const RELIEF_COLS = ${GRID.cols};
export const RELIEF_ROWS = ${GRID.rows};
export const RELIEF_CREDIT = ${ts("Relief: Copernicus DEM GLO-90, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. Coast, rivers and frontiers: made with Natural Earth (public domain). The Côa and the Águeda are traced from the DEM.")};
export const RELIEF_HEIGHTS: number[] = ${ts(heights)};
// The same, finer, over the enlarged window of the operational sheet.
export const INSET_BOUNDS = ${ts(INSET_BOUNDS)};
export const INSET_COLS = ${INSET_GRID.cols};
export const INSET_ROWS = ${INSET_GRID.rows};
export const INSET_HEIGHTS: number[] = ${ts(insetHeights)};
`,
  );
  console.log(`written to ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
